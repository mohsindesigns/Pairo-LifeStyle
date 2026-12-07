// Links abandoned carts saved before carts recorded the shopper's analytics ids to
// the visitor journey that is already stored, so "View journey" works on them too.
//
// A cart is linked only when exactly ONE visitor matches, in this order:
//   1. email: a visit signed in with the cart's email, active while the cart was being filled in;
//   2. checkout-time: a visit with activity on /checkout while the cart was being filled in, on
//      the same device type, browser and OS as the cart's saved user agent (when several match,
//      the one whose email field was filled in when the cart was first saved).
// Ambiguous or unmatched carts are left as they are. Linked carts get journeyLinkedBy, and the
// journey drawer says the link was made afterwards.
//
//   node src/scripts/link-old-cart-journeys.mjs                      (dry run, the default)
//   node src/scripts/link-old-cart-journeys.mjs --confirm-db=<db name>
//
// - Reads MONGODB_URI from the environment, or from .env.local.
// - Writes only with --confirm-db naming the database it is connected to.
// - Only touches carts with no visitorId and no journey "none" (cookies declined). Safe to rerun.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import dotenv from "dotenv";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const CONFIRM_DB = process.argv.find((a) => a.startsWith("--confirm-db="))?.slice("--confirm-db=".length) ?? null;
const DRY = !CONFIRM_DB || process.argv.includes("--dry-run");

let uri = process.env.MONGODB_URI;
if (!uri) {
  const envFile = path.join(root, ".env.local");
  if (fs.existsSync(envFile)) uri = dotenv.parse(fs.readFileSync(envFile)).MONGODB_URI;
}
if (!uri) throw new Error("No MONGODB_URI (set it, or add it to .env.local).");

// Same rules as src/lib/analyticsDimensions.js parseUserAgent (copied: that file is not loadable from here).
function parseUserAgent(ua = "") {
  const u = String(ua);
  const device = /iPad|Tablet/i.test(u) || (/Android/i.test(u) && !/Mobi/i.test(u)) ? "tablet" : /Mobi|Android|iPhone|iPod/i.test(u) ? "mobile" : "desktop";
  const browser = /Edg\//.test(u) ? "Edge" : /OPR\//.test(u) ? "Opera" : /CriOS|Chrome\//.test(u) ? "Chrome" : /FxiOS|Firefox\//.test(u) ? "Firefox" : /Safari\//.test(u) ? "Safari" : "Other";
  const os = /Windows/i.test(u) ? "Windows" : /iPhone|iPad|iPod/i.test(u) ? "iOS" : /Android/i.test(u) ? "Android" : /Mac OS X/i.test(u) ? "macOS" : /CrOS/i.test(u) ? "ChromeOS" : /Linux/i.test(u) ? "Linux" : "Other";
  return { device, browser, os };
}

await mongoose.connect(uri);
const db = mongoose.connection.db;
const dbName = db.databaseName;
if (!DRY && CONFIRM_DB !== dbName) {
  await mongoose.disconnect();
  throw new Error(`--confirm-db=${CONFIRM_DB} does not match the connected database "${dbName}". Nothing changed.`);
}

const carts = db.collection("abandonedcarts");
const sessions = db.collection("analyticssessions");
const events = db.collection("analyticsevents");
const MIN = 60000;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const todo = await carts.find(
  { visitorId: { $in: [null, ""] }, journey: { $ne: "none" } },
  { projection: { contact: 1, userAgent: 1, createdAt: 1, updatedAt: 1 } }
).toArray();

const tally = { email: 0, "checkout-time": 0, ambiguous: 0, none: 0 };
const ops = [];

for (const cart of todo) {
  const from = new Date(new Date(cart.createdAt).getTime() - 15 * MIN);
  const to = new Date(new Date(cart.updatedAt || cart.createdAt).getTime() + 5 * MIN);
  const ua = cart.userAgent ? parseUserAgent(cart.userAgent) : null;
  const sameDevice = (s) => !ua || (s.device === ua.device && s.browser === ua.browser && s.os === ua.os);
  let link = null;

  // 1. By the signed-in account's email.
  const email = String(cart.contact?.email || "").trim();
  if (email) {
    const byEmail = (await sessions.find(
      { userEmail: { $regex: `^${escape(email)}$`, $options: "i" }, startedAt: { $lte: to }, lastSeenAt: { $gte: from } },
      { projection: { sessionId: 1, visitorId: 1, device: 1, browser: 1, os: 1, lastSeenAt: 1 } }
    ).toArray()).filter(sameDevice);
    const visitors = [...new Set(byEmail.map((s) => s.visitorId))];
    if (visitors.length === 1) {
      const s = byEmail.sort((a, b) => b.lastSeenAt - a.lastSeenAt)[0];
      link = { visitorId: s.visitorId, analyticsSessionId: s.sessionId, journeyLinkedBy: "email" };
    }
  }

  // 2. By activity on /checkout while the cart was being filled in, on the same device.
  if (!link) {
    const ids = await events.distinct("sessionId", { pageType: "checkout", createdAt: { $gte: from, $lte: to } });
    const cands = ids.length
      ? (await sessions.find({ sessionId: { $in: ids } }, { projection: { sessionId: 1, visitorId: 1, device: 1, browser: 1, os: 1 } }).toArray()).filter(sameDevice)
      : [];
    let visitors = [...new Set(cands.map((s) => s.visitorId))];
    let pickFrom = cands;
    if (visitors.length > 1) {
      // Several shoppers at checkout at once: the one who filled in the email as the cart was first saved.
      const created = new Date(cart.createdAt).getTime();
      const emailed = await events.distinct("sessionId", {
        sessionId: { $in: cands.map((s) => s.sessionId) },
        name: "field_interaction", fieldName: "email", filled: true,
        createdAt: { $gte: new Date(created - 3 * MIN), $lte: new Date(created + MIN) },
      });
      pickFrom = cands.filter((s) => emailed.includes(s.sessionId));
      visitors = [...new Set(pickFrom.map((s) => s.visitorId))];
    }
    if (visitors.length === 1) {
      const s = pickFrom[0];
      link = { visitorId: s.visitorId, analyticsSessionId: s.sessionId, journeyLinkedBy: "checkout-time" };
    } else {
      tally[visitors.length > 1 ? "ambiguous" : "none"] += 1;
    }
  }

  if (link) {
    tally[link.journeyLinkedBy] += 1;
    ops.push({ updateOne: { filter: { _id: cart._id, visitorId: { $in: [null, ""] } }, update: { $set: { ...link, journey: "linked" } } } });
  }
}

console.log(`Database: ${dbName}`);
console.log(`Carts without a journey link: ${todo.length}`);
console.log(`Linkable: ${ops.length}  (by email ${tally.email} · by checkout time ${tally["checkout-time"]})`);
console.log(`Left as they are: ambiguous ${tally.ambiguous} · no matching visit ${tally.none}`);

if (DRY) {
  console.log(`Dry run: nothing changed. To write: --confirm-db=${dbName}`);
} else if (ops.length) {
  const r = await carts.bulkWrite(ops, { ordered: false });
  console.log(`Linked ${r.modifiedCount} carts.`);
}
await mongoose.disconnect();
