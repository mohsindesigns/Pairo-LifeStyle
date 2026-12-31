import crypto from "crypto";
import dbConnect from "@/lib/db";
import AbandonedCart from "@/models/AbandonedCart";
import CartReminder from "@/models/CartReminder";
import CartReminderSettings from "@/models/CartReminderSettings";
import EmailMessage from "@/models/EmailMessage";
import MarketingContact from "@/models/MarketingContact";
import Order from "@/models/Order";
import AbandonedCartEmailLog from "@/models/AbandonedCartEmailLog";
import { deliver } from "@/lib/marketing/mailer";
import { getMarketingSettings } from "@/lib/marketing/settings";
import { isSuppressed, normalizeEmail } from "@/lib/marketing/contacts";
import { delayMinutes } from "./content";
import { getCartReminderSettings, ensureSeeded, isExcluded } from "./settings";
import { loadCartLines, linesTotal, buildTags, renderForCart, restoreCartUrl, isSendable } from "./render";
import { resolveDiscount } from "./discounts";
import { cartSavings } from "./pricing";
import { getStoreCurrency } from "@/lib/storeCurrency-server";

// The reminder sequence, run by /api/cron/abandoned-carts (every 15 minutes from the server's
// crontab). For every cart that has an email and was left (no activity for "counts as left after"
// minutes), not older than "Stop after" days: the next active reminder email, in order of delay,
// once its delay has passed, exactly once per cart. Stops as soon as the shopper orders.
//
// Exactly once: a run holds a lock in the settings document (runs never overlap), and each send
// starts with an atomic claim on the cart ($push of the reminder only when it is not there yet).
// A failure before the email exists releases the claim, so the next run retries it; an email the
// mail server refused for a moment stays queued in the marketing pipeline and is retried there.

const RUN_LOCK_MS = 5 * 60_000;
const STALE_CLAIM_MS = 10 * 60_000;
export const ATTRIBUTION_DAYS = 7;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const carts = () => AbandonedCart.collection; // raw writes: never touch updatedAt (it is the "last activity")

const escapeRegExp = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const emailMatch = (email) => ({ "customer.email": new RegExp(`^\\s*${escapeRegExp(email)}\\s*$`, "i") });
// Orders that count: not trashed, not cancelled/refunded, payment not failed/refunded.
const COUNTED = { isDeleted: { $ne: true }, status: { $nin: ["Cancelled", "Refunded"] }, "payment.status": { $nin: ["Failed", "Refunded", "Cancelled"] } };

async function acquireLock(now) {
  await getCartReminderSettings();
  const lockId = crypto.randomUUID();
  const r = await CartReminderSettings.updateOne(
    { key: "main", $or: [{ "run.lockedUntil": { $exists: false } }, { "run.lockedUntil": null }, { "run.lockedUntil": { $lt: now } }] },
    { $set: { "run.lockedUntil": new Date(now.getTime() + RUN_LOCK_MS), "run.lockId": lockId } },
    { timestamps: false }
  );
  return r.modifiedCount === 1 ? lockId : null;
}

async function releaseLock(lockId) {
  await CartReminderSettings.updateOne({ key: "main", "run.lockId": lockId }, { $set: { "run.lockedUntil": null, "run.lockId": null } }, { timestamps: false }).catch(() => {});
}

const setEntry = (cartId, reminderId, fields) =>
  carts().updateOne(
    { _id: cartId, "reminders.reminderId": reminderId },
    { $set: Object.fromEntries(Object.entries(fields).map(([k, v]) => [`reminders.$.${k}`, v])) }
  );

/** Moves a cart's reminder entry to the outcome of its EmailMessage. */
async function syncEntryFromMessage(cartId, reminderId, msg) {
  if (!msg) return;
  if (msg.status === "sent") await setEntry(cartId, reminderId, { status: "sent", sentAt: msg.sentAt || new Date() });
  else if (msg.status === "failed") await setEntry(cartId, reminderId, { status: "failed", note: String(msg.error || "").slice(0, 300) });
  else if (msg.status === "skipped") {
    await setEntry(cartId, reminderId, { status: "skipped", note: msg.skipReason || "" });
    if (["unsubscribed", "bounced", "complained", "contact_deleted"].includes(msg.skipReason)) {
      await carts().updateOne({ _id: cartId }, { $set: { reminderSkip: "unsubscribed" } });
    }
  } else if (msg.status === "queued" || msg.status === "sending") await setEntry(cartId, reminderId, { status: "queued" });
}

/**
 * Entries still "sending" or "queued": syncs them with their message (delivered meanwhile by the
 * marketing queue, or retried here), and releases claims that never produced a message.
 */
async function settlePending(now, { deliverQueued, mkt }) {
  const out = { retried: 0, released: 0 };
  const pending = await AbandonedCart.find({ "reminders.status": { $in: ["sending", "queued"] } }).select("reminders").limit(500).lean();
  for (const cart of pending) {
    for (const r of cart.reminders || []) {
      if (!["sending", "queued"].includes(r.status)) continue;
      if (!r.messageId) {
        if (r.status === "sending" && r.claimedAt && now - new Date(r.claimedAt) > STALE_CLAIM_MS) {
          // The run that claimed it stopped before the email existed: free it for a retry.
          await carts().updateOne({ _id: cart._id }, { $pull: { reminders: { reminderId: r.reminderId, messageId: { $exists: false } } } });
          out.released++;
        }
        continue;
      }
      let msg = await EmailMessage.findById(r.messageId).select("status sentAt error skipReason scheduledFor").lean();
      if (msg?.status === "queued" && deliverQueued && (!msg.scheduledFor || new Date(msg.scheduledFor) <= now)) {
        await deliver({ _id: r.messageId }, { settings: mkt });
        out.retried++;
        msg = await EmailMessage.findById(r.messageId).select("status sentAt error skipReason").lean();
      }
      await syncEntryFromMessage(cart._id, r.reminderId, msg);
    }
  }
  return out;
}

/**
 * Attributes orders to reminder emails: an order by the cart's email placed within 7 days after a
 * click in one of its reminders counts as recovered by the last reminder clicked before it.
 */
export async function attributeRecoveries(now = new Date()) {
  const since = new Date(now.getTime() - 40 * 864e5);
  const list = await AbandonedCart.find({
    sequenceStartedAt: { $gte: since },
    "reminderRecovery.orderId": { $exists: false },
    "reminders.status": "sent",
  }).select("reminders reminderTo contact createdAt status").limit(500).lean();
  let attributed = 0;
  for (const cart of list) {
    // By cart, not by the entries' messageId: an email staff sent again keeps only its latest one there.
    const msgs = await EmailMessage.find({ cartId: cart._id, kind: "cart_reminder", status: "sent", clickedAt: { $exists: true } }).select("cartReminderId clickedAt clicks").lean();
    const clicks = [];
    for (const m of msgs) {
      const times = [m.clickedAt, ...(m.clicks || []).map((c) => c.at)].filter(Boolean).map((t) => new Date(t));
      for (const t of times) clicks.push({ at: t, messageId: m._id, reminderId: m.cartReminderId });
    }
    if (!clicks.length) continue;
    clicks.sort((a, b) => a.at - b.at);
    const email = cart.reminderTo || normalizeEmail(cart.contact?.email);
    if (!email) continue;
    const orders = await Order.find({
      ...emailMatch(email),
      ...COUNTED,
      createdAt: { $gte: clicks[0].at, $lte: new Date(clicks[clicks.length - 1].at.getTime() + ATTRIBUTION_DAYS * 864e5) },
    }).select("_id createdAt financials.total").sort({ createdAt: 1 }).limit(10).lean();
    for (const order of orders) {
      const t = new Date(order.createdAt);
      const click = [...clicks].reverse().find((c) => c.at <= t && t - c.at <= ATTRIBUTION_DAYS * 864e5);
      if (!click) continue;
      // One order is attributed to one cart only.
      if (await AbandonedCart.exists({ "reminderRecovery.orderId": order._id })) continue;
      const r = await carts().updateOne(
        { _id: cart._id, "reminderRecovery.orderId": { $exists: false } },
        {
          $set: {
            reminderRecovery: { orderId: order._id, total: Number(order.financials?.total) || 0, at: t, reminderId: click.reminderId, messageId: click.messageId },
            ...(cart.status === "active" ? { status: "recovered", orderId: order._id, recoveredVia: "later_order" } : {}),
          },
        }
      );
      attributed += r.modifiedCount || 0;
      break;
    }
  }
  return attributed;
}

// ── activity log (Orders › Abandoned Carts › Reminder emails › Activity) ───────────────────────

const LOG_REASONS = {
  ordered: "Already ordered",
  excluded: "On the Exclude list",
  unsubscribed: "Unsubscribed from cart reminders",
  not_opted_in: "Did not agree to marketing emails",
  frequency: "Already emailed about another cart recently",
  empty_cart: "Nothing left in the cart that can be bought",
  coupon_unavailable: "The email's coupon is switched off, expired or used up",
};

/** One row of the activity log. Best-effort: never throws. */
async function logActivity(cart, { status, reason = "", reminder = null, discount = null, lines = [], ctx = {}, msg = null, error = "" }) {
  try {
    await AbandonedCartEmailLog.create({
      cartId: cart._id,
      email: normalizeEmail(cart.contact?.email),
      firstName: String(cart.contact?.firstName || "").trim(),
      status,
      reason: LOG_REASONS[reason] || reason || "",
      trigger: ctx.trigger || "scheduler",
      triggeredBy: ctx.staffId && /^[a-f0-9]{24}$/i.test(String(ctx.staffId)) ? ctx.staffId : null,
      subject: msg?.subject || "",
      voucherCode: discount?.code || "",
      voucherKind: discount?.code ? (reminder?.discount?.mode === "coupon" ? "campaign" : "personal") : "",
      discountLabel: discount?.label || "",
      cartTotal: lines.length ? linesTotal(lines) : Number(cart.cartTotal) || 0,
      itemCount: lines.length || (cart.items || []).length,
      itemNames: (lines.length ? lines : cart.items || []).map((l) => String(l.name || "")).slice(0, 20),
      idleMinutes: ctx.settings?.idleMinutes ?? null,
      reminderId: reminder?._id || null,
      reminderName: String(reminder?.name || ""),
      emailMessageId: msg?._id || null,
      sandbox: Boolean(msg?.sandbox),
      error: String(error || msg?.error || "").slice(0, 500),
    });
  } catch (err) {
    console.error("[cart reminders] could not write the activity log:", err?.message || err);
  }
}

function conditionsMatch(reminder, cart, lines) {
  const total = linesTotal(lines);
  const ct = reminder.cartTotal || {};
  if (ct.amount != null && ct.amount !== "" && Number.isFinite(Number(ct.amount))) {
    if (ct.op === "at_most" ? total > Number(ct.amount) : total < Number(ct.amount)) return false;
  }
  const p = reminder.products || {};
  if (p.mode === "products") {
    const want = new Set((p.productIds || []).map(String));
    if (!lines.some((l) => want.has(l.productId))) return false;
  } else if (p.mode === "categories") {
    const want = new Set((p.categoryIds || []).map(String));
    const hit = lines.some((l) => [l.product.primaryCategory, ...(l.product.categories || [])].filter(Boolean).some((c) => want.has(String(c))));
    if (!hit) return false;
  }
  return true;
}

async function markSkip(cartId, reason) {
  await carts().updateOne({ _id: cartId, reminderSkip: { $exists: false } }, { $set: { reminderSkip: reason } });
}

/**
 * One cart: stop checks, then the next due reminder (claimed, coded, rendered, delivered).
 * @returns {{ cartId, result, reminderId?, reason?, code? }}
 */
async function processCart(cart, ctx) {
  const { now, settings, reminders, mkt } = ctx;
  const res = { cartId: String(cart._id) };
  const email = normalizeEmail(cart.contact?.email);
  if (!email || !EMAIL_RE.test(email)) return { ...res, result: "skip", reason: "invalid_email" };
  const entries = cart.reminders || [];
  const started = entries.length > 0;

  if (isExcluded(email, settings.exclude)) {
    await markSkip(cart._id, "excluded");
    await logActivity(cart, { status: "skipped", reason: "excluded", ctx });
    return { ...res, result: "stop", reason: "excluded" };
  }

  // An order by this email since the cart was started: the sequence stops for good.
  const order = await Order.findOne({ ...emailMatch(email), ...COUNTED, createdAt: { $gte: cart.createdAt } }).select("_id").lean();
  if (order) {
    await carts().updateOne({ _id: cart._id, status: "active" }, { $set: { status: "recovered", orderId: order._id, recoveredVia: "later_order" } });
    if (started) await logActivity(cart, { status: "skipped", reason: "ordered", ctx });
    return { ...res, result: "stop", reason: "ordered" };
  }

  const contact = await MarketingContact.findOne({ email }).select("status unsubscribeReason").lean();
  if (contact && (isSuppressed(contact.status) || contact.unsubscribeReason === "erased")) {
    await markSkip(cart._id, "unsubscribed");
    await logActivity(cart, { status: "skipped", reason: "unsubscribed", ctx });
    return { ...res, result: "stop", reason: "unsubscribed" };
  }
  if (settings.audience === "opted_in" && contact?.status !== "subscribed") {
    await markSkip(cart._id, "not_opted_in");
    await logActivity(cart, { status: "skipped", reason: "not_opted_in", ctx });
    return { ...res, result: "stop", reason: "not_opted_in" };
  }

  // Wait while the previous reminder is still on its way.
  if (entries.some((e) => e.status === "sending" || e.status === "queued")) return { ...res, result: "wait", reason: "previous_pending" };

  const done = new Set(entries.map((e) => String(e.reminderId)));
  const last = [...entries].sort((a, b) => (a.delayMinutes || 0) - (b.delayMinutes || 0)).pop();
  const lastDelay = last ? last.delayMinutes || 0 : -1;
  const lines = await loadCartLines(cart);
  if (!lines.length) {
    await markSkip(cart._id, "empty_cart");
    await logActivity(cart, { status: "skipped", reason: "empty_cart", ctx });
    return { ...res, result: "stop", reason: "empty_cart" };
  }
  // Staff picked the email (the carts list's "Send reminder"): that one, out of order and even if it already went.
  const picked = ctx.reminderId ? reminders.find((r) => String(r._id) === String(ctx.reminderId)) : null;
  if (ctx.reminderId && !picked) return { ...res, result: "skip", reason: "not_active" };
  if (picked && !isSendable(picked)) return { ...res, result: "skip", reason: "no_content" };
  if (picked && !conditionsMatch(picked, cart, lines)) return { ...res, result: "skip", reason: "conditions" };
  const next = picked || reminders.find((r) => !done.has(String(r._id)) && r.delayMin >= lastDelay && isSendable(r) && conditionsMatch(r, cart, lines));
  if (!next) return { ...res, result: "done" };
  // The cart's entry of an email being sent again: put back as it was if this send never gets as far as an email.
  const previous = picked ? entries.find((e) => String(e.reminderId) === String(next._id)) || null : null;

  const leftAt = new Date(cart.updatedAt).getTime() + settings.idleMinutes * 60_000;
  let dueAt = leftAt + next.delayMin * 60_000;
  // Spacing follows the previous email in the sequence (the highest delay sent so far).
  const lastSent = [...entries].filter((e) => e.sentAt).sort((a, b) => (a.delayMinutes || 0) - (b.delayMinutes || 0)).pop();
  if (lastSent) dueAt = Math.max(dueAt, new Date(lastSent.sentAt).getTime() + Math.max(0, next.delayMin - (lastSent.delayMinutes || 0)) * 60_000);
  if (!ctx.force && now.getTime() < dueAt) return { ...res, result: "wait", reason: "not_due", reminderId: String(next._id) };

  // Frequency limit: a new sequence only when this address had fewer than N in the last D days.
  if (!started) {
    const recent = await AbandonedCart.countDocuments({
      reminderTo: email,
      _id: { $ne: cart._id },
      sequenceStartedAt: { $gte: new Date(now.getTime() - settings.frequency.days * 864e5) },
    });
    if (recent >= settings.frequency.count) {
      await markSkip(cart._id, "frequency");
      await logActivity(cart, { status: "skipped", reason: "frequency", ctx });
      return { ...res, result: "stop", reason: "frequency" };
    }
  }

  // Atomic claim: only one run can add this reminder to this cart.
  const claim = previous
    ? await carts().updateOne(
        { _id: cart._id, status: "active", reminders: { $elemMatch: { reminderId: next._id, status: { $in: ["sent", "failed", "skipped"] }, claimedAt: previous.claimedAt ?? null } } },
        { $set: { "reminders.$.status": "sending", "reminders.$.claimedAt": now, reminderTo: email } }
      )
    : await carts().updateOne(
        { _id: cart._id, status: "active", "reminders.reminderId": { $ne: next._id } },
        {
          $push: { reminders: { reminderId: next._id, delayMinutes: next.delayMin, status: "sending", claimedAt: now } },
          $set: { reminderTo: email },
          $min: { sequenceStartedAt: now },
        }
      );
  if (claim.modifiedCount !== 1) return { ...res, result: "skip", reason: "already_claimed" };

  // Takes a first-time claim back, as if this email had never been tried on the cart.
  const releaseClaim = async () => {
    await carts().updateOne({ _id: cart._id }, { $pull: { reminders: { reminderId: next._id, messageId: { $exists: false } } } });
    if (!started) await carts().updateOne({ _id: cart._id, reminders: { $size: 0 } }, { $unset: { sequenceStartedAt: "", reminderTo: "" } });
  };

  let messageId = null;
  try {
    const fresh = await AbandonedCart.findById(cart._id).select("reminders").lean();
    const discount = await resolveDiscount(next, { ...cart, reminders: fresh?.reminders || [] }, email, now);
    if (discount?.unavailable) {
      // An email staff picked leaves no trace, so the cart's automatic emails carry on.
      if (previous) await setEntry(cart._id, next._id, previous);
      else if (picked) await releaseClaim();
      else await setEntry(cart._id, next._id, { status: "skipped", note: "coupon_unavailable" });
      await logActivity(cart, { status: "skipped", reason: "coupon_unavailable", reminder: next, lines, ctx });
      return { ...res, result: "skip", reason: "coupon_unavailable", reminderId: String(next._id) };
    }
    // An email with its own code already says what that gives; the others show the price checkout has now.
    const savings = discount ? null : await cartSavings(cart, lines, { email });
    const tags = buildTags({ cart, lines, discount, savings, settings: mkt, checkoutUrl: await restoreCartUrl(cart._id), now, currency: await getStoreCurrency() });
    const content = await renderForCart(next, { tags, settings: mkt });
    const msg = await EmailMessage.create({
      kind: "cart_reminder",
      to: email,
      contactId: contact?._id,
      subject: content.subject || "(no subject)",
      preheader: content.preheader || undefined,
      html: content.html,
      label: String(next.name || "Cart reminder").slice(0, 300),
      fromName: mkt.fromName,
      fromEmail: mkt.fromEmail || undefined,
      replyTo: mkt.replyTo || undefined,
      cartReminderId: next._id,
      cartId: cart._id,
      status: "queued",
      scheduledFor: now,
    });
    messageId = msg._id;
    await setEntry(cart._id, next._id, { messageId, code: discount?.code || null, codeExpiresAt: discount?.expiresAt || null });
    const r = await deliver({ _id: msg._id }, { settings: mkt });
    const after = await EmailMessage.findById(msg._id).select("status sentAt error skipReason sandbox subject").lean();
    await syncEntryFromMessage(cart._id, next._id, after);
    const logStatus = after?.status === "sent" ? "sent" : after?.status === "skipped" ? "skipped" : after?.status === "failed" ? "gave-up" : "failed";
    await logActivity(cart, {
      status: logStatus,
      reason: after?.status === "queued" ? "The mail server did not accept it yet; it is retried automatically" : after?.skipReason || "",
      reminder: next, discount, lines, ctx,
      msg: { _id: msg._id, subject: after?.subject || content.subject, sandbox: after?.sandbox, error: after?.error },
    });
    const sentOk = after?.status === "sent";
    return {
      ...res,
      result: sentOk ? "sent" : after?.status === "queued" ? "queued" : r.status,
      ...(sentOk ? {} : { reason: after?.error || after?.skipReason || r.error || r.skipReason || undefined }),
      reminderId: String(next._id),
      reminderName: next.name,
      code: discount?.code || undefined,
      sandbox: r.sandbox || undefined,
    };
  } catch (err) {
    if (!messageId && previous) {
      await setEntry(cart._id, next._id, previous);
    } else if (!messageId) {
      // Nothing was created: release the claim so the next run retries this reminder.
      await releaseClaim();
    }
    console.error(`[cart reminders] cart ${cart._id} failed:`, err?.message || err);
    await logActivity(cart, { status: "failed", reminder: next, lines, ctx, error: err?.message || String(err) });
    return { ...res, result: "error", reason: String(err?.message || err).slice(0, 300), reminderId: String(next._id) };
  }
}

/**
 * One check: settles pending emails, attributes recovered orders and, when "Automatic emails" is on,
 * sends every reminder that is due. Records the check (shown as "Last check" in the admin).
 */
export async function runCartReminders({ now: nowArg, limit = 200, deadlineMs = 25_000, trigger = "scheduler" } = {}) {
  const started = Date.now();
  const now = nowArg || new Date();
  await dbConnect();
  await ensureSeeded();
  const lockId = await acquireLock(now);
  if (!lockId) return { skipped: "busy" };
  const out = { enabled: false, deliveryMode: null, scanned: 0, sent: 0, waiting: 0, stopped: 0, skipped: 0, failed: 0, retried: 0, released: 0, attributed: 0, results: [] };
  let error;
  try {
    const settings = await getCartReminderSettings();
    const mkt = await getMarketingSettings();
    out.enabled = settings.enabled;
    out.deliveryMode = mkt.deliveryMode;

    const settled = await settlePending(now, { deliverQueued: settings.enabled, mkt });
    out.retried = settled.retried;
    out.released = settled.released;
    out.attributed = await attributeRecoveries(now);
    if (!settings.enabled) return out;

    const reminders = await activeReminders();
    if (!reminders.length) return out;

    const minDelay = reminders[0].delayMin;
    const list = await AbandonedCart.find({
      status: "active",
      isDeleted: { $ne: true },
      // Carts Pairo's earlier emails already went to are not emailed again by the sequence.
      "recoveryEmail.sent": { $ne: true },
      reminderSkip: { $exists: false },
      "contact.email": { $regex: EMAIL_RE.source },
      updatedAt: {
        $lte: new Date(now.getTime() - (settings.idleMinutes + minDelay) * 60_000),
        $gte: new Date(now.getTime() - settings.stopAfterDays * 864e5),
      },
    }).sort({ updatedAt: 1 }).limit(Math.max(1, Math.min(limit, 1000))).lean();

    const ctx = { now, settings, reminders, mkt, trigger };
    for (const cart of list) {
      if (Date.now() - started > deadlineMs) break;
      out.scanned++;
      const r = await processCart(cart, ctx);
      if (r.result === "sent") out.sent++;
      else if (r.result === "wait" || r.result === "done") out.waiting++;
      else if (r.result === "stop") out.stopped++;
      else if (r.result === "failed" || r.result === "error") out.failed++;
      else out.skipped++;
      if (r.result !== "done" && !(r.result === "wait" && r.reason === "not_due")) out.results.push(r);
    }
    return out;
  } catch (err) {
    error = String(err?.message || err).slice(0, 500);
    throw err;
  } finally {
    out.ms = Date.now() - started;
    await CartReminderSettings.updateOne(
      { key: "main" },
      { $set: { lastRun: { at: now, ms: out.ms, sent: out.sent, skipped: out.skipped + out.stopped, failed: out.failed, enabled: out.enabled, ...(error ? { error } : {}) } } },
      { timestamps: false }
    ).catch(() => {});
    await releaseLock(lockId);
  }
}


/** The active reminder emails in sequence order, each with `delayMin`. */
async function activeReminders() {
  return (await CartReminder.find({ active: true }).lean())
    .map((r) => ({ ...r, delayMin: delayMinutes(r.delay) }))
    .sort((a, b) => a.delayMin - b.delayMin || new Date(a.createdAt) - new Date(b.createdAt));
}

/**
 * The active reminder emails staff can send to one cart ("Send reminder" in Orders › Abandoned Carts).
 * fits: the cart meets the email's conditions and the email has content. status/sentAt: what this cart already got.
 * @returns {Promise<null | { cart, emails: Array<{ reminder, fits, status, sentAt }> }>} null = no such cart
 */
export async function remindersForCart(cartId) {
  await dbConnect();
  await ensureSeeded();
  const cart = await AbandonedCart.findOne({ _id: cartId, isDeleted: { $ne: true } }).lean();
  if (!cart) return null;
  const [reminders, lines] = await Promise.all([activeReminders(), loadCartLines(cart)]);
  const emails = reminders.map((reminder) => {
    const entry = (cart.reminders || []).find((e) => String(e.reminderId) === String(reminder._id));
    return { reminder, fits: isSendable(reminder) && conditionsMatch(reminder, cart, lines), status: entry?.status || "", sentAt: entry?.sentAt || null };
  });
  return { cart, emails };
}

/**
 * "Send now" on one cart (Orders › Abandoned Carts): sends its next reminder email right away,
 * without waiting for the email's delay. With `reminderId`, the email staff picked instead, again if
 * it already went. Every other rule still applies (ordered, unsubscribed, excluded, conditions), and
 * it works while automatic emails are off.
 * @returns {Promise<{ result, reason?, reminderId?, code?, sandbox? }>}
 */
export async function sendNextReminderNow(cartId, { staffId = null, reminderId = null } = {}) {
  await dbConnect();
  await ensureSeeded();
  const now = new Date();
  const cart = await AbandonedCart.findOne({ _id: cartId, isDeleted: { $ne: true } }).lean();
  if (!cart) return { result: "error", reason: "Cart not found" };
  if (cart.status !== "active") return { result: "stop", reason: "ordered" };
  const settings = await getCartReminderSettings();
  const mkt = await getMarketingSettings();
  const reminders = await activeReminders();
  if (!reminders.length) return { result: "done", reason: "no_active_emails" };
  return processCart(cart, { now, settings, reminders, mkt, trigger: "manual", staffId, reminderId, force: true });
}
