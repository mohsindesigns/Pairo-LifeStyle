import { NextResponse } from "next/server";
import crypto from "crypto";
import mongoose from "mongoose";
import MarketingContact from "@/models/MarketingContact";
import MarketingList from "@/models/MarketingList";
import { SOURCE_TYPES, SOURCES } from "@/lib/marketing/sources";
import { suppressionAddress } from "@/lib/marketing/segments";
import { logActivities, normalizeTags } from "@/lib/marketing/contacts";
import { prepareImportRows } from "@/components/admin/marketing/audience/csv";
import { importConsentText, IMPORT_MAX_ROWS } from "@/components/admin/marketing/audience/constants";
import { logAction } from "@/lib/audit";
import { requireMarketing, errorResponse, jsonError, isObjectId } from "../_lib/audience-server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const CHUNK_MAX = 5000;
const LOOKUP_BATCH = 5000;
const COLUMN_KEYS = ["email", "firstName", "lastName", "fullName", "phone", "tags"];
const SUPPRESSED = ["unsubscribed", "bounced", "complained"];

/**
 * POST /api/admin/marketing/contacts/import
 * The browser parses the CSV (csv.js) and sends only the mapped columns:
 * {
 *   mode: "preview" | "import",
 *   columns: ["email", "firstName", ...]   -- what each value in a row is (subset of COLUMN_KEYS),
 *   rows: [["a@b.com", "Ann", ...], ...]    -- preview: the whole file (<= 50,000 rows); import: one chunk (<= 5,000)
 *   options: { category = "import", listId?, tags?: string[], status: "not_subscribed" | "subscribed", attest?: true, fileName?, importId? }
 * }
 * preview -> counts (valid / invalid / duplicates / new / existing / suppressed / will subscribe ...) + sample rows, writes nothing.
 * import  -> one batched bulkWrite for the chunk, returns { created, updated, subscribed, suppressed, invalid, duplicates }.
 * Existing contacts are never downgraded and unsubscribed / bounced / complained ones are never resubscribed:
 * an import only fills empty names/phone, adds the category, tags and list, and lifts not_subscribed to
 * subscribed when the admin chose "subscribed" and attested consent. Imports do not trigger automations.
 */
export async function POST(req) {
  const auth = await requireMarketing("create");
  if (auth.response) return auth.response;
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return jsonError("The request body must be JSON.", 400);
    const mode = body.mode === "import" ? "import" : body.mode === "preview" ? "preview" : null;
    if (!mode) return jsonError('mode must be "preview" or "import".', 400);

    // columns -> mapping indexes
    const columns = Array.isArray(body.columns) ? body.columns.map(String) : [];
    if (!columns.includes("email")) return jsonError("Map one column to Email.", 400, { field: "mapping" });
    if (columns.some((c) => !COLUMN_KEYS.includes(c)) || new Set(columns).size !== columns.length) return jsonError("Invalid column mapping.", 400, { field: "mapping" });
    const mapping = Object.fromEntries(columns.map((c, i) => [c, i]));

    const rows = body.rows;
    if (!Array.isArray(rows) || rows.some((r) => !Array.isArray(r))) return jsonError("rows must be an array of arrays.", 400);
    if (!rows.length) return jsonError("The file has no data rows.", 400);
    const max = mode === "preview" ? IMPORT_MAX_ROWS : CHUNK_MAX;
    if (rows.length > max) return jsonError(`At most ${max.toLocaleString()} rows ${mode === "preview" ? "per import" : "per request"}.`, 400);

    // options
    const o = body.options && typeof body.options === "object" ? body.options : {};
    const category = o.category || "import";
    if (!SOURCE_TYPES.includes(category)) return jsonError(`Unknown category "${category}".`, 400, { field: "category" });
    const status = o.status === "subscribed" ? "subscribed" : "not_subscribed";
    if (o.status && !["subscribed", "not_subscribed"].includes(o.status)) return jsonError("Status must be subscribed or not subscribed.", 400, { field: "status" });
    if (status === "subscribed" && o.attest !== true) {
      return jsonError("To import people as subscribed, confirm that they gave permission to be emailed.", 400, { field: "attest" });
    }
    const extraTags = normalizeTags(Array.isArray(o.tags) ? o.tags : String(o.tags || "").split(","));
    let list = null;
    if (o.listId) {
      if (!isObjectId(String(o.listId))) return jsonError("Invalid list.", 400, { field: "listId" });
      list = await MarketingList.findById(o.listId).select("name type").lean();
      if (!list) return jsonError("That list no longer exists.", 404, { field: "listId" });
      if (list.type !== "static") return jsonError("Contacts can only be imported into a static list, not a segment.", 400, { field: "listId" });
    }
    const fileName = String(o.fileName || "").replace(/[\u0000-\u001f]/g, "").slice(0, 150);
    const importId = /^[a-z0-9-]{6,40}$/i.test(String(o.importId || "")) ? String(o.importId) : crypto.randomUUID();

    // validate
    const { valid, invalid, duplicates } = prepareImportRows(rows.map((r) => r.map((v) => (v == null ? "" : String(v).slice(0, 1000)))), mapping);

    // existing + suppressed lookups
    const existing = new Map();
    const suppressed = new Set();
    for (let i = 0; i < valid.length; i += LOOKUP_BATCH) {
      const batch = valid.slice(i, i + LOOKUP_BATCH);
      const emails = batch.map((r) => r.email);
      const holders = batch.map((r) => suppressionAddress(r.email));
      const [docs, supp] = await Promise.all([
        MarketingContact.find({ email: { $in: emails } }).select("email status firstName lastName phone sources.type tags lists").lean(),
        MarketingContact.find({ email: { $in: holders } }).select("email").lean(),
      ]);
      for (const d of docs) existing.set(d.email, d);
      const suppHolders = new Set(supp.map((d) => d.email));
      for (const r of batch) if (suppHolders.has(suppressionAddress(r.email))) suppressed.add(r.email);
    }

    const outcome = (r) => {
      if (suppressed.has(r.email)) return "suppressed";
      const ex = existing.get(r.email);
      if (!ex) return status === "subscribed" ? "new_subscribed" : "new";
      if (SUPPRESSED.includes(ex.status)) return "existing_kept_" + ex.status;
      if (status === "subscribed" && ex.status === "not_subscribed") return "existing_subscribed";
      return "existing";
    };

    if (mode === "preview") {
      const counts = { new: 0, existing: 0, suppressed: 0, willSubscribe: 0, keptUnsubscribed: 0, alreadySubscribed: 0 };
      for (const r of valid) {
        const out = outcome(r);
        if (out === "suppressed") counts.suppressed++;
        else if (out.startsWith("new")) {
          counts.new++;
          if (out === "new_subscribed") counts.willSubscribe++;
        } else {
          counts.existing++;
          if (out.startsWith("existing_kept_")) counts.keptUnsubscribed++;
          if (out === "existing_subscribed") counts.willSubscribe++;
          if (existing.get(r.email)?.status === "subscribed") counts.alreadySubscribed++;
        }
      }
      return NextResponse.json({
        mode,
        total: rows.length,
        valid: valid.length,
        invalid: invalid.length,
        duplicates: duplicates.length,
        ...counts,
        toImport: valid.length - counts.suppressed,
        category: { type: category, label: SOURCES[category].label },
        list: list ? { _id: String(list._id), name: list.name } : null,
        status,
        samples: {
          valid: valid.slice(0, 8).map((r) => ({ ...r, outcome: outcome(r) })),
          invalid: invalid.slice(0, 50),
          duplicates: duplicates.slice(0, 20),
          suppressed: valid.filter((r) => suppressed.has(r.email)).slice(0, 20).map((r) => ({ row: r.row, email: r.email })),
        },
      });
    }

    // ── import one chunk ──
    const now = new Date();
    const staffEmail = auth.session.user.email || "an admin";
    const listOid = list ? new mongoose.Types.ObjectId(String(list._id)) : null;
    const src = { type: category, refId: importId, label: fileName ? `CSV import: ${fileName}` : "CSV import", at: now };
    const consent = status === "subscribed"
      ? { marketing: true, method: "import", text: importConsentText(staffEmail, fileName), at: now }
      : { marketing: false };

    const ops = [];
    const opInfo = []; // parallel to ops: { kind, row, ex }
    let suppressedCount = 0;
    for (const r of valid) {
      if (suppressed.has(r.email)) {
        suppressedCount++;
        continue;
      }
      const tags = [...new Set([...(r.tags || []), ...extraTags])];
      const ex = existing.get(r.email);
      if (!ex) {
        ops.push({
          updateOne: {
            filter: { email: r.email },
            update: {
              $setOnInsert: {
                email: r.email, firstName: r.firstName || "", lastName: r.lastName || "", phone: r.phone || "",
                status, sources: [src], consent, tags, lists: listOid ? [listOid] : [],
                stats: { orders: 0, spent: 0, emailsSent: 0, opens: 0, clicks: 0 }, notes: "", createdAt: now, updatedAt: now,
              },
            },
            upsert: true,
          },
        });
        opInfo.push({ kind: "new", row: r });
        continue;
      }
      const update = { $set: { updatedAt: now } };
      if (r.firstName && !ex.firstName) update.$set.firstName = r.firstName;
      if (r.lastName && !ex.lastName) update.$set.lastName = r.lastName;
      if (r.phone && !ex.phone) update.$set.phone = r.phone;
      const addToSet = {};
      const newTags = tags.filter((t) => !(ex.tags || []).includes(t));
      if (newTags.length) addToSet.tags = { $each: newTags };
      const joinsList = listOid && !(ex.lists || []).some((l) => String(l) === String(listOid));
      if (joinsList) addToSet.lists = listOid;
      if (Object.keys(addToSet).length) update.$addToSet = addToSet;
      const hasSource = (ex.sources || []).some((s) => s.type === category);
      if (!hasSource) update.$push = { sources: src };
      ops.push({ updateOne: { filter: { _id: ex._id }, update } });
      opInfo.push({ kind: "existing", row: r, ex, newTags, joinsList, sourceAdded: !hasSource });
      if (status === "subscribed" && ex.status === "not_subscribed") {
        ops.push({ updateOne: { filter: { _id: ex._id, status: "not_subscribed" }, update: { $set: { status: "subscribed", consent } } } });
        opInfo.push({ kind: "subscribe", row: r, ex });
      }
    }

    let created = 0;
    let subscribed = 0;
    const activities = [];
    if (ops.length) {
      let result;
      try {
        result = await MarketingContact.collection.bulkWrite(ops, { ordered: false });
      } catch (e) {
        // ordered:false keeps going after a failed op; report partial success (e.g. a race on a new email)
        if (!e?.result) throw e;
        result = e.result;
      }
      const upserted = result.upsertedIds || {};
      for (const [idx, id] of Object.entries(upserted)) {
        const info = opInfo[Number(idx)];
        if (!info) continue;
        created++;
        activities.push({ contactId: id, type: "created", data: { source: category, via: "import" }, at: now });
        activities.push({ contactId: id, type: "imported", data: { importId, file: fileName, category, list: list?.name, tags: [...new Set([...(info.row.tags || []), ...extraTags])] }, at: now });
        if (status === "subscribed") {
          subscribed++;
          activities.push({ contactId: id, type: "subscribed", data: { method: "import" }, at: now });
        }
      }
      for (const info of opInfo) {
        if (info.kind === "existing") {
          activities.push({
            contactId: info.ex._id,
            type: "imported",
            data: { importId, file: fileName, category, sourceAdded: info.sourceAdded, list: info.joinsList ? list?.name : undefined, tags: info.newTags },
            at: now,
          });
        }
      }
      // which "subscribe" ops actually changed a doc is not reported per op; re-check those contacts
      const subIds = opInfo.filter((i) => i.kind === "subscribe").map((i) => i.ex._id);
      if (subIds.length) {
        const nowSub = await MarketingContact.find({ _id: { $in: subIds }, status: "subscribed", "consent.method": "import", "consent.at": now }).select("_id").lean();
        subscribed += nowSub.length;
        for (const c of nowSub) activities.push({ contactId: c._id, type: "subscribed", data: { method: "import", from: "not_subscribed" }, at: now });
      }
      await logActivities(activities);
    }

    if (listOid) {
      const n = await MarketingContact.countDocuments({ lists: listOid });
      await MarketingList.updateOne({ _id: listOid }, { $set: { contactCount: n, countedAt: now } });
    }
    const updated = opInfo.filter((i) => i.kind === "existing").length;
    if (body.last === true || body.first === true) {
      await logAction(req, auth.session, "IMPORT_MARKETING_CONTACTS", "marketing", { message: `CSV import ${fileName}`, importId, category, status });
    }
    return NextResponse.json({
      mode,
      importId,
      rows: rows.length,
      created,
      updated,
      subscribed,
      suppressed: suppressedCount,
      invalid: invalid.length,
      duplicates: duplicates.length,
    });
  } catch (e) {
    return errorResponse(e, "contacts.import");
  }
}
