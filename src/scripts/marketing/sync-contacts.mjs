#!/usr/bin/env node
// Backfills the email-marketing contacts from every lead and customer source already in the
// database (src/lib/marketing/sync.js: newsletter sign-ups, contact messages, customers, orders,
// custom jacket and gifting enquiries, affiliate applications, product questions, abandoned checkouts) and
// recomputes order stats. Idempotent: running it again changes nothing. Never subscribes anyone
// without a recorded opt-in and emits no marketing events (no automation is started by it).
//
// Usage:
//   node src/scripts/marketing/sync-contacts.mjs --dry-run                 # preview, writes nothing
//   node src/scripts/marketing/sync-contacts.mjs --confirm-db=<db name>    # write
//   options: --json (machine-readable result)
//
// The database comes from MONGODB_URI, or from .env.local when MONGODB_URI is not set. The script
// prints the database it connected to and refuses to write unless --confirm-db names exactly that
// database. On a network whose resolver refuses Atlas SRV lookups, preload a DNS fix:
//   node --require ./dns-fix.cjs src/scripts/marketing/sync-contacts.mjs --dry-run
import fs from "fs";
import path from "path";
import module from "module";
import { fileURLToPath, pathToFileURL } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const SRC = path.join(ROOT, "src");
const SRC_URL = pathToFileURL(SRC + path.sep).href;

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");
const dryRun = flag("dry-run");
const asJson = flag("json");
const confirmDb = option("confirm-db");

if (flag("help") || flag("h")) {
  console.log("Usage: node src/scripts/marketing/sync-contacts.mjs (--dry-run | --confirm-db=<database name>) [--json]");
  process.exit(0);
}

// ── let Node load the app's modules: "@/..." imports, extensionless paths, ESM .js files ──
const hooks = {
  resolve(specifier, context, nextResolve) {
    let spec = specifier;
    if (spec === "server-only") spec = "@/lib/test-stubs/server-only.js"; // a script is server-side
    if (spec.startsWith("@/")) spec = pathToFileURL(path.join(SRC, spec.slice(2))).href;
    const inApp = spec.startsWith(SRC_URL) || ((spec.startsWith("./") || spec.startsWith("../")) && context.parentURL?.startsWith(SRC_URL));
    if (inApp && !path.extname(spec.split("?")[0])) {
      for (const suffix of [".js", "/index.js"]) {
        try {
          return nextResolve(spec + suffix, context);
        } catch {
          // try the next form
        }
      }
    }
    try {
      return nextResolve(spec, context);
    } catch (err) {
      // Bare package subpaths without an exports map ("next/server") need the extension in ESM.
      if (/^[a-z@][^:]*$/i.test(spec) && !path.extname(spec)) return nextResolve(spec + ".js", context);
      throw err;
    }
  },
  load(url, context, nextLoad) {
    if (url.startsWith(SRC_URL) && url.endsWith(".js")) return nextLoad(url, { ...context, format: "module" });
    return nextLoad(url, context);
  },
};
if (typeof module.registerHooks === "function") {
  module.registerHooks(hooks);
} else {
  console.error("This script needs Node 22.15 or newer (module.registerHooks).");
  process.exit(1);
}

// ── environment ──
let envSource = "MONGODB_URI from the environment";
if (!process.env.MONGODB_URI) {
  const envFile = path.join(ROOT, ".env.local");
  if (fs.existsSync(envFile)) {
    const { default: dotenv } = await import("dotenv");
    dotenv.config({ path: envFile, quiet: true });
    envSource = ".env.local";
  }
}
if (!process.env.MONGODB_URI) {
  console.error("No database: set MONGODB_URI or add it to .env.local.");
  process.exit(1);
}

const { default: mongoose } = await import("mongoose");
const { default: dbConnect } = await import("@/lib/db");

const line = (s = "") => { if (!asJson) console.log(s); };

try {
  await dbConnect();
} catch (err) {
  console.error("Could not connect to MongoDB:", err?.message || err);
  process.exit(1);
}
const dbName = mongoose.connection.name;
const host = mongoose.connection.host;

line("Marketing contacts sync");
line(`  database : ${dbName}   (host ${host}; ${envSource})`);
line(`  mode     : ${dryRun ? "DRY RUN (nothing will be written)" : "WRITE"}`);

if (!dryRun && confirmDb !== dbName) {
  console.error("");
  console.error(`Refusing to write: connected to database "${dbName}".`);
  console.error(`Re-run with --confirm-db=${dbName} to write to it, or with --dry-run to preview.`);
  await mongoose.disconnect();
  process.exit(2);
}

const { syncAllContacts } = await import("@/lib/marketing/sync");
let result;
try {
  result = await syncAllContacts({ dryRun });
} catch (err) {
  console.error("Sync failed:", err?.stack || err);
  await mongoose.disconnect();
  process.exit(1);
}
await mongoose.disconnect();

if (asJson) {
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}

const verb = dryRun ? "would be " : "";
const pad = (v, n) => String(v).padStart(n);
line("");
line(`Per category (records read from the source -> contact ${verb}created / ${verb}updated / unchanged / invalid email):`);
line(`  ${"category".padEnd(30)} ${pad("records", 8)} ${pad("created", 8)} ${pad("updated", 8)} ${pad("unchanged", 10)} ${pad("invalid", 8)}`);
for (const [type, c] of Object.entries(result.categories)) {
  if (type === "import" || type === "manual") continue; // admin-only categories: nothing to backfill
  const extra = type === "abandoned_cart" && c.removed ? `   (${c.removed} ${verb}removed: cart was recovered)` : "";
  line(`  ${c.label.padEnd(30)} ${pad(c.scanned, 8)} ${pad(c.created, 8)} ${pad(c.updated, 8)} ${pad(c.skipped, 10)} ${pad(c.invalid, 8)}${extra}`);
}
const t = result.totals;
line(`  ${"TOTAL".padEnd(30)} ${pad(t.scanned, 8)} ${pad(t.created, 8)} ${pad(t.updated, 8)} ${pad(t.skipped, 10)} ${pad(t.invalid, 8)}`);
line("");
const o = result.orderStats;
line(`Order stats (from the Order collection): ${o.buyers} buyers, ${o.updated} ${verb}updated, ${o.unchanged} unchanged, ${o.reset} ${verb}reset to zero`);
const ORDER = ["subscribed", "not_subscribed", "unsubscribed", "bounced", "complained"];
const fmt = (c) => {
  const keys = [...ORDER, ...Object.keys(c.byStatus).filter((k) => !ORDER.includes(k))].filter((k) => c.byStatus[k]);
  return `${c.total} (${keys.map((k) => `${k} ${c.byStatus[k]}`).join(", ") || "none"})`;
};
line(`Contacts before: ${fmt(result.contactsBefore)}`);
line(`Contacts after${dryRun ? " (projected)" : ""} : ${fmt(result.contactsAfter)}`);
const changed = t.created + t.updated + (result.categories.abandoned_cart.removed || 0) + o.updated + o.reset;
line("");
line(changed === 0
  ? "Nothing to change: the contacts are already in sync."
  : dryRun
    ? `A real run would make ${changed} change(s). Run again with --confirm-db=${dbName} to apply.`
    : `Done: ${changed} change(s) written in ${Math.round(result.durationMs / 100) / 10}s. A second run should report nothing to change.`);
process.exit(0);
