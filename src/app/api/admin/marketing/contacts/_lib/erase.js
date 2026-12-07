// GDPR erase for marketing contacts (used by DELETE /contacts/[id] and the bulk "delete" action). Not a route.
import mongoose from "mongoose";
import MarketingContact from "@/models/MarketingContact";
import MarketingActivity from "@/models/MarketingActivity";
import EmailMessage from "@/models/EmailMessage";
import { suppressionAddress, ERASED_REASON } from "@/lib/marketing/segments";

const BATCH = 250;

/**
 * GDPR erase. For each contact ({ _id, email }):
 * - every MarketingActivity row is deleted;
 * - queued emails to them are skipped (reason "erased") and their email log is anonymised
 *   (address replaced, HTML / text / subject / preheader / click URLs removed; send and open
 *   counts stay so campaign reports still add up);
 * - running automation enrollments are exited;
 * - the contact document becomes an anonymous suppression record: email = sha256(email)@erased.invalid,
 *   status unsubscribed, unsubscribeReason "erased", no name / phone / sources / tags / lists / notes / stats.
 *   Admin lists and counts hide it; import and manual add refuse the same address again.
 * Batched: a few round trips per 250 contacts.
 * @returns {Promise<{ erased: number }>}
 */
export async function eraseContacts(contacts) {
  let erased = 0;
  const now = new Date();
  const list = (contacts || []).filter((c) => c && c._id && c.email && c.unsubscribeReason !== ERASED_REASON);
  for (let i = 0; i < list.length; i += BATCH) {
    const batch = list.slice(i, i + BATCH);
    const ids = batch.map((c) => c._id);
    const emails = batch.map((c) => c.email);
    const who = { $or: [{ contactId: { $in: ids } }, { to: { $in: emails } }] };

    await MarketingActivity.deleteMany({ contactId: { $in: ids } });
    await EmailMessage.updateMany({ ...who, status: "queued" }, { $set: { status: "skipped", skipReason: "erased" } });
    await EmailMessage.collection.bulkWrite(
      batch.map((c) => ({
        updateMany: {
          filter: { $or: [{ contactId: c._id }, { to: c.email }] },
          update: { $set: { to: suppressionAddress(c.email), subject: "[erased]", html: "", text: "", updatedAt: now }, $unset: { clicks: 1, preheader: 1 } },
        },
      })),
      { ordered: false }
    );
    try {
      await mongoose.connection.collection("automationenrollments").updateMany(
        { contactId: { $in: ids }, status: { $in: ["active", "waiting"] } },
        { $set: { status: "exited", context: {}, updatedAt: now } }
      );
    } catch {
      /* automations not installed */
    }

    const ops = batch.map((c) => ({
      updateOne: {
        filter: { _id: c._id },
        update: {
          $set: {
            email: suppressionAddress(c.email), firstName: "", lastName: "", phone: "", status: "unsubscribed",
            unsubscribedAt: now, unsubscribeReason: ERASED_REASON, sources: [], tags: [], lists: [],
            consent: { marketing: false }, notes: "", stats: {}, updatedAt: now,
          },
          $unset: { customerId: 1, bouncedAt: 1, orderRefs: 1 },
        },
      },
    }));
    try {
      const r = await MarketingContact.collection.bulkWrite(ops, { ordered: false });
      erased += r.modifiedCount || 0;
    } catch (e) {
      // Duplicate key = a suppression record for that address already exists: drop the duplicate doc.
      const writeErrors = e?.writeErrors || e?.result?.result?.writeErrors || [];
      if (!writeErrors.length || writeErrors.some((w) => (w.code ?? w.err?.code) !== 11000)) throw e;
      erased += e?.result?.modifiedCount ?? e?.result?.nModified ?? 0;
      const dupIds = writeErrors.map((w) => batch[w.index ?? w.err?.index]?._id).filter(Boolean);
      if (dupIds.length) {
        const d = await MarketingContact.collection.deleteMany({ _id: { $in: dupIds } });
        erased += d.deletedCount || 0;
      }
    }
  }
  return { erased };
}
