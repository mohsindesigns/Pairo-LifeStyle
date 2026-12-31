import mongoose from "mongoose";
import dbConnect from "@/lib/db";
import MarketingContact from "@/models/MarketingContact";
import Subscriber from "@/models/Subscriber";
import Submission from "@/models/Submission";
import Customer from "@/models/Customer";
import Order from "@/models/Order";
import AffiliateApplication from "@/models/AffiliateApplication";
import ProductQuestion from "@/models/ProductQuestion";
import AbandonedCart from "@/models/AbandonedCart";
import CustomJacketInquiry from "@/models/CustomJacketInquiry";
import CorporateGiftingInquiry from "@/models/CorporateGiftingInquiry";
import { normalizeEmail, logActivities, erasedAddress } from "./contacts";
import { SOURCES, SOURCE_TYPES, SUPPRESSED_STATUSES } from "./sources";
import { OPT_IN_TEXT } from "./consent-text";
import { markSyncRun } from "./settings";
import { splitName, round2, COUNTED_ORDER_FILTER, ORDER_NET_EXPR, cartLabelMoney } from "./capture";
import { getStoreCurrency } from "@/lib/storeCurrency-server";

// Backfill: builds the marketing audience from everything already in the database (every place a
// lead or customer was ever stored). Same rules as live capture (src/lib/marketing/capture.js):
//   - one source entry per category, names / phone / customer link only filled when empty;
//   - an opt-in only ever upgrades `not_subscribed` to `subscribed`, and only from a recorded
//     opt-in: an active Subscriber, a newsletter-form submission, a ticked sign-up or checkout box;
//   - a newsletter-form sign-up dated AFTER an unsubscribe lifts `unsubscribed` (the person signed
//     up again, as the live newsletter form does); bounced / complained are never lifted;
//   - an "Unsubscribed" Subscriber marks the contact unsubscribed unless it already is suppressed
//     or has a newer opt-in;
//   - order stats are recomputed from the Order collection;
//   - no marketing events are emitted (a backfill must not start welcome series for everybody).
// Idempotent: a second run finds nothing to change. Batched: every source is read with a cursor
// and written with bulkWrite, BATCH documents at a time.

const BATCH = 500;
const NAME_MAX = 100;
const PHONE_MAX = 50;
const LABEL_MAX = 300;

const clip = (v, max) => (v === null || v === undefined ? "" : String(v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max));
const validDate = (d) => (d && !Number.isNaN(new Date(d).getTime()) ? new Date(d) : null);
const idOf = (v) => {
  if (!v) return null;
  if (v instanceof mongoose.Types.ObjectId) return v;
  const s = String(v);
  return /^[a-f0-9]{24}$/i.test(s) ? new mongoose.Types.ObjectId(s) : null;
};

// ── the sources: each maps one stored record to the contact intents it implies ──
// intent: { type, email, refId, label, at, firstName, lastName, phone, customerId,
//           consent?: { method, text, ip, at }, unsubscribe?: { at, reason }, removeCartRef? }

function newsletterConsent(text, at, ip) {
  return { method: "newsletter_form", text, ip: ip ? clip(ip, 100) : undefined, at };
}

const PASSES = [
  {
    // Legacy subscriber list (managed under Contact > Subscribers). Runs first so its
    // unsubscribes are known before any later record could count as an opt-in.
    name: "subscribers",
    model: Subscriber,
    filter: {},
    select: "email status source createdAt updatedAt",
    map: (d) => [{
      type: "newsletter",
      email: d.email,
      refId: d._id,
      label: `Subscriber list (${d.source || "form"})`,
      at: d.createdAt,
      consent: d.status === "Subscribed"
        ? newsletterConsent(`${OPT_IN_TEXT.newsletter} (subscriber list: ${d.source || "form"})`, d.createdAt)
        : null,
      unsubscribe: d.status === "Unsubscribed"
        ? { at: d.updatedAt || d.createdAt, reason: "Unsubscribed in the store's subscriber list" }
        : null,
    }],
  },
  {
    // Newsletter form submissions ("Email Subscriber") and contact-page messages.
    name: "submissions",
    model: Submission,
    filter: { isDeleted: { $ne: true }, status: { $nin: ["Spam", "Trash"] } },
    select: "name email phone subject sourceForm sourcePage ipAddress createdAt",
    map: (d) => d.sourceForm === "Email Subscriber"
      ? [{
          type: "newsletter",
          email: d.email,
          refId: d._id,
          label: `Newsletter form (${d.sourcePage || "Footer"})`,
          at: d.createdAt,
          // The stored name of a newsletter sign-up is just the email's local part: not a name.
          consent: newsletterConsent(`${OPT_IN_TEXT.newsletter} (${d.sourcePage || "Footer"})`, d.createdAt, d.ipAddress),
        }]
      : [{
          type: "contact_form",
          email: d.email,
          refId: d._id,
          label: d.subject || d.sourceForm || "Contact form",
          at: d.createdAt,
          ...splitName(d.name),
          phone: d.phone,
        }],
  },
  {
    // Customer accounts.
    name: "customers",
    model: Customer,
    filter: { isDeleted: { $ne: true } },
    select: "name email phone marketingOptIn createdAt",
    map: (d) => [{
      type: "customer",
      email: d.email,
      refId: d._id,
      label: "Customer account",
      at: d.createdAt,
      ...splitName(d.name),
      phone: d.phone,
      customerId: d._id,
      consent: d.marketingOptIn === true
        ? { method: "signup_checkbox", text: OPT_IN_TEXT.signup, at: d.createdAt }
        : null,
    }],
  },
  {
    name: "orders",
    model: Order,
    filter: { isDeleted: { $ne: true } },
    sort: { createdAt: 1 },
    select: "orderNumber customer.email customer.userId customer.ipAddress shippingAddress.fullName shippingAddress.phone marketingOptIn createdAt",
    map: (d) => [{
      type: "order",
      email: d.customer?.email,
      refId: d._id,
      label: `Order ${d.orderNumber}`,
      at: d.createdAt,
      ...splitName(d.shippingAddress?.fullName),
      phone: d.shippingAddress?.phone,
      customerId: d.customer?.userId,
      consent: d.marketingOptIn === true
        ? { method: "checkout_checkbox", text: OPT_IN_TEXT.checkout, ip: d.customer?.ipAddress && d.customer.ipAddress !== "unknown" ? clip(d.customer.ipAddress, 100) : undefined, at: d.createdAt }
        : null,
    }],
  },
  {
    // Name, email and phone only: the application's banking and identity fields are never read.
    name: "affiliate applications",
    model: AffiliateApplication,
    filter: {},
    select: "name email phone status referralCode createdAt",
    map: (d) => [{
      type: "affiliate",
      email: d.email,
      refId: d._id,
      label: `Affiliate application${d.referralCode ? ` (${d.referralCode})` : ""}: ${d.status || "Pending"}`,
      at: d.createdAt,
      ...splitName(d.name),
      phone: d.phone,
    }],
  },
  {
    name: "custom jacket enquiries",
    model: CustomJacketInquiry,
    filter: { isDeleted: { $ne: true } },
    select: "firstName lastName email phone createdAt",
    map: (d) => [{
      type: "custom_jacket",
      email: d.email,
      refId: d._id,
      label: "Custom jacket enquiry",
      at: d.createdAt,
      firstName: d.firstName,
      lastName: d.lastName,
      phone: d.phone,
    }],
  },
  {
    name: "corporate gifting requests",
    model: CorporateGiftingInquiry,
    filter: { isDeleted: { $ne: true } },
    select: "company contactName email phone createdAt",
    map: (d) => [{
      type: "corporate_gifting",
      email: d.email,
      refId: d._id,
      label: `Corporate gifting: ${d.company || "company"}`,
      at: d.createdAt,
      ...splitName(d.contactName),
      phone: d.phone,
    }],
  },
  {
    name: "product questions",
    model: ProductQuestion,
    filter: { isDeleted: { $ne: true } },
    select: "customerName customerEmail createdAt",
    map: (d) => [{
      type: "product_question",
      email: d.customerEmail,
      refId: d._id,
      label: "Product question",
      at: d.createdAt,
      ...splitName(d.customerName),
    }],
  },
  {
    // A recovered cart became an order: drop the abandoned-checkout entry that points at it (added
    // by live capture or an earlier run). Runs before the active carts so a newer active cart of
    // the same person can take the category's place in this same run.
    name: "recovered checkouts",
    model: AbandonedCart,
    filter: { status: "recovered" },
    select: "_id",
    map: (d) => [{ type: "abandoned_cart", removeCartRef: String(d._id) }],
  },
  {
    // Active carts that carry an email are abandoned checkouts.
    name: "abandoned checkouts",
    model: AbandonedCart,
    filter: { status: "active", "contact.email": { $exists: true, $nin: [null, ""] } },
    select: "contact shippingAddress.fullName shippingAddress.phone items cartTotal cartSubtotal createdAt",
    map: (d, { currency } = {}) => {
      const fromAddress = splitName(d.shippingAddress?.fullName);
      const n = (d.items || []).length;
      return [{
        type: "abandoned_cart",
        email: d.contact?.email,
        refId: d._id,
        label: `Checkout started: ${n} item${n === 1 ? "" : "s"}, ${cartLabelMoney(round2(d.cartTotal || d.cartSubtotal), currency)}`,
        at: d.createdAt,
        firstName: d.contact?.firstName || fromAddress.firstName,
        lastName: d.contact?.lastName || fromAddress.lastName,
        phone: d.contact?.phone || d.shippingAddress?.phone,
      }];
    },
  },
];

// ── state and planning ──

function emptyCounts() {
  const categories = {};
  for (const type of SOURCE_TYPES) {
    categories[type] = { label: SOURCES[type].label, scanned: 0, created: 0, updated: 0, skipped: 0, invalid: 0 };
  }
  categories.abandoned_cart.removed = 0;
  return categories;
}

function toState(doc) {
  return {
    _id: doc._id,
    isNew: false,
    isSeed: doc.isSeed === true,
    email: doc.email,
    firstName: doc.firstName || "",
    lastName: doc.lastName || "",
    phone: doc.phone || "",
    customerId: doc.customerId || null,
    status: doc.status || "not_subscribed",
    sources: Array.isArray(doc.sources) ? doc.sources.map((s) => ({ ...s })) : [],
    consent: doc.consent ? { ...doc.consent } : { marketing: false },
    unsubscribedAt: doc.unsubscribedAt || null,
    stats: doc.stats || {},
  };
}

// Raw driver writes store undefined as null: leave empty keys out instead.
function compact(obj) {
  for (const k of Object.keys(obj)) if (obj[k] === undefined || obj[k] === null || obj[k] === "") delete obj[k];
  return obj;
}

function sourceEntry(intent) {
  return compact({
    type: intent.type,
    refId: intent.refId ? clip(intent.refId, 200) : undefined,
    label: clip(intent.label, LABEL_MAX) || undefined,
    at: validDate(intent.at) || new Date(),
  });
}

function consentEntry(c) {
  return compact({
    marketing: true,
    method: c.method,
    text: clip(c.text, 1000) || undefined,
    ip: c.ip ? clip(c.ip, 100) : undefined,
    at: validDate(c.at) || new Date(),
  });
}

function hasNewerOptIn(state, at) {
  const consentAt = validDate(state.consent?.at);
  return state.status === "subscribed" && consentAt && at && consentAt > at;
}

/**
 * Applies one intent to a contact state in memory. Returns the list of changes (empty = no-op);
 * each change also becomes a conditional write (see writesFor).
 */
function plan(state, intent, names) {
  const changes = [];
  if (!state.sources.some((s) => s.type === intent.type)) {
    const src = sourceEntry(intent);
    state.sources.push(src);
    changes.push({ kind: "source", src });
  }
  for (const field of ["firstName", "lastName", "phone"]) {
    if (names[field] && !state[field]) {
      state[field] = names[field];
      changes.push({ kind: "fill", field, value: names[field] });
    }
  }
  const custId = idOf(intent.customerId);
  if (custId && !state.customerId) {
    state.customerId = custId;
    changes.push({ kind: "fill", field: "customerId", value: custId });
  }

  if (intent.unsubscribe) {
    const at = validDate(intent.unsubscribe.at) || new Date();
    const open = state.status === "not_subscribed" || (state.status === "subscribed" && !hasNewerOptIn(state, at));
    if (open) {
      state.status = "unsubscribed";
      state.unsubscribedAt = at;
      state.consent = { ...state.consent, marketing: false };
      changes.push({ kind: "unsubscribe", at, reason: intent.unsubscribe.reason });
    }
  }

  if (intent.consent) {
    const consent = consentEntry(intent.consent);
    if (state.status === "not_subscribed") {
      state.status = "subscribed";
      state.consent = consent;
      changes.push({ kind: "subscribe", consent });
    } else if (
      state.status === "unsubscribed" &&
      consent.method === "newsletter_form" &&
      state.unsubscribedAt && consent.at > new Date(state.unsubscribedAt)
    ) {
      // Signed up again through the newsletter form after unsubscribing.
      const since = new Date(state.unsubscribedAt);
      state.status = "subscribed";
      state.consent = consent;
      state.unsubscribedAt = null;
      changes.push({ kind: "resubscribe", consent, since });
    }
  }
  return changes;
}

function newContactDoc(state, now) {
  return {
    _id: state._id,
    email: state.email,
    firstName: state.firstName,
    lastName: state.lastName,
    phone: state.phone,
    status: state.status,
    sources: state.sources,
    consent: state.consent,
    tags: [],
    lists: [],
    ...(state.customerId ? { customerId: state.customerId } : {}),
    stats: { orders: 0, spent: 0, emailsSent: 0, opens: 0, clicks: 0 },
    ...(state.status === "unsubscribed"
      ? { unsubscribedAt: state.unsubscribedAt || now, unsubscribeReason: state.unsubscribeReason || "Unsubscribed in the store's subscriber list" }
      : {}),
    notes: "",
    createdAt: now,
    updatedAt: now,
  };
}

/** Conditional writes for the changes on an existing contact: safe if a live capture races us. */
function writesFor(state, changes, now) {
  const ops = [];
  for (const c of changes) {
    if (c.kind === "source") {
      ops.push({ updateOne: { filter: { _id: state._id, "sources.type": { $ne: c.src.type } }, update: { $push: { sources: c.src }, $set: { updatedAt: now } } } });
    } else if (c.kind === "fill") {
      const empty = c.field === "customerId"
        ? { $or: [{ customerId: { $exists: false } }, { customerId: null }] }
        : { $or: [{ [c.field]: { $exists: false } }, { [c.field]: null }, { [c.field]: "" }] };
      ops.push({ updateOne: { filter: { _id: state._id, ...empty }, update: { $set: { [c.field]: c.value, updatedAt: now } } } });
    } else if (c.kind === "subscribe") {
      ops.push({ updateOne: { filter: { _id: state._id, status: "not_subscribed" }, update: { $set: { status: "subscribed", consent: c.consent, updatedAt: now } } } });
    } else if (c.kind === "resubscribe") {
      ops.push({
        updateOne: {
          filter: { _id: state._id, status: "unsubscribed", unsubscribedAt: { $lt: c.consent.at } },
          update: { $set: { status: "subscribed", consent: c.consent, updatedAt: now }, $unset: { unsubscribedAt: 1, unsubscribeReason: 1 } },
        },
      });
    } else if (c.kind === "unsubscribe") {
      ops.push({
        updateOne: {
          filter: {
            _id: state._id,
            $or: [
              { status: "not_subscribed" },
              { status: "subscribed", $or: [{ "consent.at": { $exists: false } }, { "consent.at": null }, { "consent.at": { $lte: c.at } }] },
            ],
          },
          update: { $set: { status: "unsubscribed", unsubscribedAt: c.at, unsubscribeReason: c.reason, "consent.marketing": false, updatedAt: now } },
        },
      });
    }
  }
  return ops;
}

function activitiesFor(contactId, changes, now) {
  const rows = [];
  for (const c of changes) {
    if (c.kind === "source") rows.push({ contactId, type: "source_added", data: { type: c.src.type, refId: c.src.refId, label: c.src.label, via: "sync" }, at: now });
    else if (c.kind === "subscribe") rows.push({ contactId, type: "subscribed", data: { method: c.consent.method, via: "sync", originalAt: c.consent.at }, at: now });
    else if (c.kind === "resubscribe") rows.push({ contactId, type: "resubscribed", data: { method: c.consent.method, via: "sync", originalAt: c.consent.at }, at: now });
    else if (c.kind === "unsubscribe") rows.push({ contactId, type: "unsubscribed", data: { reason: c.reason, via: "sync", originalAt: c.at }, at: now });
  }
  return rows;
}

const CONTACT_PROJECTION = { email: 1, status: 1, sources: 1, consent: 1, firstName: 1, lastName: 1, phone: 1, customerId: 1, unsubscribedAt: 1, stats: 1, isSeed: 1 };

async function loadStates(emails, ctx) {
  const map = new Map();
  if (!emails.length) return map;
  const docs = await MarketingContact.collection.find({ email: { $in: emails } }, { projection: CONTACT_PROJECTION }).toArray();
  for (const d of docs) map.set(d.email, toState(d));
  if (ctx.dryRun) for (const e of emails) if (ctx.overlay.has(e)) map.set(e, ctx.overlay.get(e));
  return map;
}

async function applyBatch(records, pass, ctx) {
  const now = new Date();
  const intents = [];
  const cartRefsToRemove = [];
  const currency = await getStoreCurrency();
  for (const rec of records) {
    for (const intent of pass.map(rec, { currency })) {
      if (intent.removeCartRef) {
        cartRefsToRemove.push(intent.removeCartRef);
        continue;
      }
      const counts = ctx.categories[intent.type];
      counts.scanned += 1;
      const email = normalizeEmail(intent.email);
      if (!email) {
        counts.invalid += 1;
        continue;
      }
      intents.push({ ...intent, email });
    }
  }

  const states = await loadStates([...new Set(intents.map((i) => i.email))], ctx);
  const ops = [];
  const pendingActivities = [];
  const created = new Map(); // email -> state (inserted at the end of the batch)

  for (const intent of intents) {
    const counts = ctx.categories[intent.type];
    const names = {
      firstName: clip(intent.firstName, NAME_MAX),
      lastName: clip(intent.lastName, NAME_MAX),
      phone: clip(intent.phone, PHONE_MAX),
    };
    let state = states.get(intent.email);
    if (!state) {
      state = {
        _id: new mongoose.Types.ObjectId(),
        isNew: true,
        firstSource: intent.type,
        email: intent.email,
        firstName: "",
        lastName: "",
        phone: "",
        customerId: null,
        status: "not_subscribed",
        sources: [],
        consent: { marketing: false },
        unsubscribedAt: null,
        stats: {},
      };
      plan(state, intent, names);
      if (state.status === "unsubscribed") state.unsubscribeReason = intent.unsubscribe?.reason;
      states.set(intent.email, state);
      created.set(intent.email, state);
      counts.created += 1;
      continue;
    }
    const changes = plan(state, intent, names);
    if (!changes.length) {
      counts.skipped += 1;
      continue;
    }
    counts.updated += 1;
    if (state.isNew) {
      if (state.status === "unsubscribed" && intent.unsubscribe) state.unsubscribeReason = intent.unsubscribe.reason;
      continue; // folded into the insert below
    }
    ops.push(...writesFor(state, changes, now));
    pendingActivities.push(...activitiesFor(state._id, changes, now));
  }

  // New contacts: one upsert each (does nothing if a live capture created the address meanwhile;
  // the next run then merges this record into it).
  // Addresses erased on request (GDPR delete) are never re-created from old records.
  if (created.size) {
    const byHash = new Map([...created.keys()].map((email) => [erasedAddress(email), email]));
    const erased = await MarketingContact.find({ email: { $in: [...byHash.keys()] } }).select("email").lean();
    for (const doc of erased) {
      created.delete(byHash.get(doc.email));
      counts.created -= 1;
      counts.skipped += 1;
    }
  }
  const inserts = [];
  for (const state of created.values()) {
    inserts.push(state);
    ops.push({ updateOne: { filter: { email: state.email }, update: { $setOnInsert: newContactDoc(state, now) }, upsert: true } });
  }

  if (ctx.dryRun) {
    for (const state of states.values()) ctx.overlay.set(state.email, state);
  } else if (ops.length) {
    const res = await MarketingContact.collection.bulkWrite(ops, { ordered: true });
    const inserted = new Set(Object.values(res.upsertedIds || {}).map(String));
    for (const state of inserts) {
      if (!inserted.has(String(state._id))) continue;
      pendingActivities.push({ contactId: state._id, type: "created", data: { source: state.firstSource, via: "sync" }, at: now });
      for (const src of state.sources) {
        pendingActivities.push({ contactId: state._id, type: "source_added", data: { type: src.type, refId: src.refId, label: src.label, via: "sync" }, at: now });
      }
      if (state.status === "subscribed") pendingActivities.push({ contactId: state._id, type: "subscribed", data: { method: state.consent.method, via: "sync", originalAt: state.consent.at }, at: now });
      if (state.status === "unsubscribed") pendingActivities.push({ contactId: state._id, type: "unsubscribed", data: { reason: state.unsubscribeReason, via: "sync" }, at: now });
    }
  }
  if (!ctx.dryRun && pendingActivities.length) await logActivities(pendingActivities);

  // Recovered carts: drop the abandoned-checkout entry that points at them.
  if (cartRefsToRemove.length) {
    const filter = { sources: { $elemMatch: { type: "abandoned_cart", refId: { $in: cartRefsToRemove } } } };
    if (ctx.dryRun) {
      const affected = await MarketingContact.collection.find(filter, { projection: { email: 1 } }).toArray();
      let n = 0;
      for (const d of affected) {
        const st = ctx.overlay.get(d.email);
        if (st && !st.sources.some((s) => s.type === "abandoned_cart" && cartRefsToRemove.includes(s.refId))) continue;
        n += 1;
        if (st) st.sources = st.sources.filter((s) => !(s.type === "abandoned_cart" && cartRefsToRemove.includes(s.refId)));
      }
      ctx.categories.abandoned_cart.removed += n;
    } else {
      const res = await MarketingContact.collection.updateMany(filter, {
        $pull: { sources: { type: "abandoned_cart", refId: { $in: cartRefsToRemove } } },
        $set: { updatedAt: now },
      });
      ctx.categories.abandoned_cart.removed += res.modifiedCount || 0;
    }
  }
}

async function runPass(pass, ctx) {
  const query = pass.model.find(pass.filter).select(pass.select).sort(pass.sort || { _id: 1 }).lean();
  const cursor = query.cursor({ batchSize: BATCH });
  let batch = [];
  for await (const doc of cursor) {
    batch.push(doc);
    if (batch.length >= BATCH) {
      await applyBatch(batch, pass, ctx);
      batch = [];
    }
  }
  if (batch.length) await applyBatch(batch, pass, ctx);
}

// ── order stats ──

const sameDate = (a, b) => (a ? new Date(a).getTime() : null) === (b ? new Date(b).getTime() : null);

function statsDiffer(current, next) {
  return (
    (Number(current?.orders) || 0) !== next.orders ||
    round2(current?.spent) !== next.spent ||
    !sameDate(current?.firstOrderAt, next.firstOrderAt) ||
    !sameDate(current?.lastOrderAt, next.lastOrderAt)
  );
}

function statsWrite(id, next, now) {
  const $set = { "stats.orders": next.orders, "stats.spent": next.spent, updatedAt: now };
  const $unset = {};
  if (next.firstOrderAt) $set["stats.firstOrderAt"] = next.firstOrderAt;
  else $unset["stats.firstOrderAt"] = 1;
  if (next.lastOrderAt) $set["stats.lastOrderAt"] = next.lastOrderAt;
  else $unset["stats.lastOrderAt"] = 1;
  return { updateOne: { filter: { _id: id }, update: Object.keys($unset).length ? { $set, $unset } : { $set } } };
}

async function applyStatsBatch(rows, ctx) {
  const now = new Date();
  const states = await loadStates(rows.map((r) => r._id), ctx);
  const ops = [];
  for (const row of rows) {
    const next = { orders: row.orders, spent: round2(row.spent), firstOrderAt: row.firstOrderAt || null, lastOrderAt: row.lastOrderAt || null };
    const state = states.get(row._id);
    // No contact for this address (invalid email), or fake seed data (its stats are made up on purpose).
    if (!state || state.isSeed) continue;
    ctx.orderStats.buyers += 1;
    if (!statsDiffer(state.stats, next)) {
      ctx.orderStats.unchanged += 1;
      continue;
    }
    ctx.orderStats.updated += 1;
    if (ctx.dryRun) state.stats = next;
    else ops.push(statsWrite(state._id, next, now));
  }
  if (ops.length) await MarketingContact.collection.bulkWrite(ops, { ordered: false });
}

async function syncOrderStats(ctx) {
  const seen = new Set();
  const cursor = Order.aggregate([
    { $match: COUNTED_ORDER_FILTER },
    {
      $project: {
        email: { $toLower: { $trim: { input: { $ifNull: ["$customer.email", ""] } } } },
        net: ORDER_NET_EXPR,
        createdAt: 1,
      },
    },
    { $match: { email: { $ne: "" } } },
    { $group: { _id: "$email", orders: { $sum: 1 }, spent: { $sum: "$net" }, firstOrderAt: { $min: "$createdAt" }, lastOrderAt: { $max: "$createdAt" } } },
  ]).allowDiskUse(true).cursor({ batchSize: BATCH });

  let batch = [];
  for await (const row of cursor) {
    seen.add(row._id);
    batch.push(row);
    if (batch.length >= BATCH) {
      await applyStatsBatch(batch, ctx);
      batch = [];
    }
  }
  if (batch.length) await applyStatsBatch(batch, ctx);

  // Contacts that still show orders the Order collection no longer counts (cancelled, refunded, trashed).
  const now = new Date();
  const zero = { orders: 0, spent: 0, firstOrderAt: null, lastOrderAt: null };
  const stale = MarketingContact.collection.find(
    { isSeed: { $ne: true }, $or: [{ "stats.orders": { $gt: 0 } }, { "stats.spent": { $gt: 0 } }] },
    { projection: { email: 1 }, batchSize: BATCH }
  );
  let ops = [];
  for await (const d of stale) {
    if (seen.has(d.email)) continue;
    ctx.orderStats.reset += 1;
    if (!ctx.dryRun) ops.push(statsWrite(d._id, zero, now));
    if (ops.length >= BATCH) {
      await MarketingContact.collection.bulkWrite(ops, { ordered: false });
      ops = [];
    }
  }
  if (ops.length) await MarketingContact.collection.bulkWrite(ops, { ordered: false });
}

async function contactCensus() {
  const rows = await MarketingContact.collection.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]).toArray();
  const byStatus = {};
  let total = 0;
  for (const r of rows) {
    byStatus[r._id || "unknown"] = r.n;
    total += r.n;
  }
  return { total, byStatus };
}

/**
 * Backfills marketing contacts from every lead and customer source in the database.
 *
 * @param {{ dryRun?: boolean }} options  dryRun: compute and report, write nothing.
 * @returns {Promise<{ dryRun, database, durationMs, categories: Record<type, { label, scanned, created,
 *   updated, skipped, invalid, removed? }>, orderStats: { buyers, updated, unchanged, reset },
 *   totals: { scanned, created, updated, skipped, invalid }, contactsBefore, contactsAfter }>}
 *   In a dry run, created/updated are what a real run would do; contactsAfter is the projection.
 */
export async function syncAllContacts({ dryRun = false } = {}) {
  const started = Date.now();
  await dbConnect();
  const ctx = {
    dryRun: Boolean(dryRun),
    overlay: new Map(), // dry run only: the would-be state of every contact touched so far
    categories: emptyCounts(),
    orderStats: { buyers: 0, updated: 0, unchanged: 0, reset: 0 },
  };
  const contactsBefore = await contactCensus();

  for (const pass of PASSES) await runPass(pass, ctx);
  await syncOrderStats(ctx);

  const totals = { scanned: 0, created: 0, updated: 0, skipped: 0, invalid: 0 };
  for (const c of Object.values(ctx.categories)) for (const k of Object.keys(totals)) totals[k] += c[k] || 0;

  let contactsAfter;
  if (ctx.dryRun) {
    const byStatus = { ...contactsBefore.byStatus };
    let total = contactsBefore.total;
    const before = new Map();
    const touched = [...ctx.overlay.values()].filter((s) => !s.isNew).map((s) => s.email);
    for (let i = 0; i < touched.length; i += BATCH) {
      const docs = await MarketingContact.collection.find({ email: { $in: touched.slice(i, i + BATCH) } }, { projection: { email: 1, status: 1 } }).toArray();
      for (const d of docs) before.set(d.email, d.status);
    }
    for (const s of ctx.overlay.values()) {
      if (s.isNew) {
        total += 1;
        byStatus[s.status] = (byStatus[s.status] || 0) + 1;
      } else if (before.has(s.email) && before.get(s.email) !== s.status) {
        byStatus[before.get(s.email)] -= 1;
        byStatus[s.status] = (byStatus[s.status] || 0) + 1;
      }
    }
    contactsAfter = { total, byStatus, projected: true };
  } else {
    contactsAfter = await contactCensus();
    await markSyncRun(); // never throws; records MarketingSettings.lastSyncAt
  }

  return {
    dryRun: ctx.dryRun,
    database: mongoose.connection.name,
    durationMs: Date.now() - started,
    categories: ctx.categories,
    orderStats: ctx.orderStats,
    totals,
    contactsBefore,
    contactsAfter,
    suppressedStatuses: SUPPRESSED_STATUSES,
  };
}
