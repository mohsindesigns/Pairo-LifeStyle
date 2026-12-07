// Pure tests for the segment compiler (no database): every field kind and every operator,
// validation errors, and the consent gate of buildAudienceFilter when no lists are involved.
import { describe, it, expect } from "vitest";
import mongoose from "mongoose";
import { parseCsv, csvRow, prepareImportRows, unguard } from "@/components/admin/marketing/audience/csv";
import { suggestMapping } from "@/components/admin/marketing/audience/constants";
import {
  compileRules,
  validateRules,
  buildAudienceFilter,
  normalizeAudience,
  consentFilter,
  suppressionAddress,
  SegmentRuleError,
  SEGMENT_FIELDS,
  SEGMENT_OPS,
} from "@/lib/marketing/segments";

const NOW = new Date("2026-11-27T12:00:00.000Z");
const DAY = 864e5;
const one = (field, op, value) => compileRules({ match: "all", conditions: [{ field, op, value }] }, { now: NOW });
const LIST_A = "64b7f0c2a1b2c3d4e5f60718";
const LIST_B = "64b7f0c2a1b2c3d4e5f60719";

describe("compileRules: structure", () => {
  it("empty or missing rules match everyone", () => {
    expect(compileRules(undefined)).toEqual({});
    expect(compileRules(null)).toEqual({});
    expect(compileRules({ match: "all", conditions: [] })).toEqual({});
    expect(compileRules({ match: "any", conditions: [] })).toEqual({});
  });

  it("a single condition is returned unwrapped", () => {
    expect(one("status", "is", "subscribed")).toEqual({ status: "subscribed" });
  });

  it("match all -> $and, match any -> $or", () => {
    const conds = [
      { field: "status", op: "is", value: "subscribed" },
      { field: "orders", op: "gte", value: 1 },
    ];
    expect(compileRules({ match: "all", conditions: conds }, { now: NOW })).toEqual({
      $and: [{ status: "subscribed" }, { "stats.orders": { $gte: 1 } }],
    });
    expect(compileRules({ match: "any", conditions: conds }, { now: NOW })).toEqual({
      $or: [{ status: "subscribed" }, { "stats.orders": { $gte: 1 } }],
    });
  });

  it("match defaults to all", () => {
    expect(compileRules({ conditions: [{ field: "tag", op: "is", value: "vip" }, { field: "orders", op: "gt", value: 2 }] })).toEqual({
      $and: [{ tags: "vip" }, { "stats.orders": { $gt: 2 } }],
    });
  });

  it("supports nested groups", () => {
    const f = compileRules(
      {
        match: "all",
        conditions: [
          { field: "status", op: "is", value: "subscribed" },
          { match: "any", conditions: [{ field: "source", op: "is", value: "order" }, { field: "tag", op: "is", value: "vip" }] },
        ],
      },
      { now: NOW }
    );
    expect(f).toEqual({ $and: [{ status: "subscribed" }, { $or: [{ "sources.type": "order" }, { tags: "vip" }] }] });
  });

  it("an empty nested group inside any makes the group match everyone", () => {
    expect(compileRules({ match: "any", conditions: [{ field: "tag", op: "is", value: "x" }, { match: "all", conditions: [] }] })).toEqual({});
    expect(compileRules({ match: "all", conditions: [{ field: "tag", op: "is", value: "x" }, { match: "all", conditions: [] }] })).toEqual({ tags: "x" });
  });
});

describe("compileRules: validation", () => {
  const bad = (rules, msg) => {
    expect(() => compileRules(rules)).toThrow(SegmentRuleError);
    if (msg) expect(() => compileRules(rules)).toThrow(msg);
  };

  it("rejects unknown fields and ops", () => {
    bad({ conditions: [{ field: "password", op: "is", value: "x" }] }, /Unknown field/);
    bad({ conditions: [{ field: "status", op: "gt", value: 1 }] }, /does not support/);
    bad({ conditions: [{ field: "orders", op: "contains", value: "1" }] }, /does not support/);
    bad({ conditions: [{ field: "created_at", op: "exists" }] }, /does not support/);
    bad({ conditions: [{ field: "email", op: "$where", value: "1" }] });
    bad({ conditions: [{ field: "__proto__", op: "is", value: "1" }] }, /Unknown field/);
  });

  it("rejects bad structure", () => {
    bad("status=subscribed");
    bad([]);
    bad({ match: "some", conditions: [] }, /match/);
    bad({ conditions: "x" }, /array/);
    bad({ conditions: [null] });
    bad({ conditions: Array.from({ length: 51 }, () => ({ field: "tag", op: "exists" })) }, /at most 50/);
    bad({ conditions: [{ conditions: [{ conditions: [{ conditions: [{ field: "tag", op: "exists" }] }] }] }] }, /nested/);
  });

  it("rejects bad values", () => {
    bad({ conditions: [{ field: "status", op: "is", value: "vip" }] }, /not a valid option/);
    bad({ conditions: [{ field: "source", op: "is", value: "facebook" }] }, /not a valid option/);
    bad({ conditions: [{ field: "source", op: "is", value: [] }] }, /at least one/);
    bad({ conditions: [{ field: "list", op: "is", value: "nope" }] }, /not a valid list/);
    bad({ conditions: [{ field: "list", op: "is", value: { $ne: null } }] });
    bad({ conditions: [{ field: "orders", op: "gt", value: "abc" }] }, /needs a number/);
    bad({ conditions: [{ field: "orders", op: "gt", value: "" }] }, /needs a number/);
    bad({ conditions: [{ field: "spent", op: "lt", value: { $gt: 0 } }] }, /needs a number/);
    bad({ conditions: [{ field: "created_at", op: "in_last_days", value: 0 }] }, /whole number of days/);
    bad({ conditions: [{ field: "created_at", op: "in_last_days", value: 2.5 }] }, /whole number of days/);
    bad({ conditions: [{ field: "created_at", op: "before", value: "not a date" }] }, /valid date/);
    bad({ conditions: [{ field: "email", op: "contains", value: "" }] }, /needs a value/);
    bad({ conditions: [{ field: "email", op: "contains", value: { $regex: "." } }] }, /text value/);
    bad({ conditions: [{ field: "firstName", op: "is", value: "x".repeat(201) }] }, /too long/);
    bad({ conditions: [{ field: "tag", op: "is", value: "   " }] }, /needs a tag/);
  });

  it("validateRules returns ok/error instead of throwing", () => {
    expect(validateRules({ conditions: [{ field: "tag", op: "is", value: "a" }] })).toEqual({ ok: true, filter: { tags: "a" } });
    const r = validateRules({ conditions: [{ field: "nope", op: "is", value: "a" }] });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Unknown field/);
  });

  it("every registered field lists only known ops", () => {
    for (const [field, def] of Object.entries(SEGMENT_FIELDS)) {
      for (const op of def.ops) expect(SEGMENT_OPS[op], `${field}.${op}`).toBeTruthy();
    }
  });
});

describe("compileRules: enum fields (status, source)", () => {
  it("status is / is_not, single and multiple", () => {
    expect(one("status", "is", "subscribed")).toEqual({ status: "subscribed" });
    expect(one("status", "is", ["subscribed", "not_subscribed"])).toEqual({ status: { $in: ["subscribed", "not_subscribed"] } });
    expect(one("status", "is_not", "bounced")).toEqual({ status: { $ne: "bounced" } });
    expect(one("status", "is_not", ["bounced", "complained"])).toEqual({ status: { $nin: ["bounced", "complained"] } });
  });

  it("source is / is_not (category membership)", () => {
    expect(one("source", "is", "contact_form")).toEqual({ "sources.type": "contact_form" });
    expect(one("source", "is", ["order", "customer", "order"])).toEqual({ "sources.type": { $in: ["order", "customer"] } });
    expect(one("source", "is_not", "abandoned_cart")).toEqual({ "sources.type": { $nin: ["abandoned_cart"] } });
  });
});

describe("compileRules: tag", () => {
  it("is / is_not", () => {
    expect(one("tag", "is", " vip ")).toEqual({ tags: "vip" });
    // same normalisation as contacts.js (lowercase, single spaces)
    expect(one("tag", "is", "  VIP   Buyer ")).toEqual({ tags: "vip buyer" });
    expect(one("tag", "is", ["vip", "wholesale"])).toEqual({ tags: { $in: ["vip", "wholesale"] } });
    expect(one("tag", "is_not", "vip")).toEqual({ tags: { $nin: ["vip"] } });
  });
  it("contains / not_contains are case-insensitive and regex-safe", () => {
    const c = one("tag", "contains", "a.b");
    expect(c.tags.$regex).toBeInstanceOf(RegExp);
    expect(c.tags.$regex.source).toBe("a\\.b");
    expect(c.tags.$regex.flags).toBe("i");
    const n = one("tag", "not_contains", "(x)");
    expect(n.tags.$not.source).toBe("\\(x\\)");
  });
  it("exists / not_exists use the first array element", () => {
    expect(one("tag", "exists")).toEqual({ "tags.0": { $exists: true } });
    expect(one("tag", "not_exists")).toEqual({ "tags.0": { $exists: false } });
  });
});

describe("compileRules: list", () => {
  it("is / is_not cast to ObjectId", () => {
    const f = one("list", "is", LIST_A);
    expect(f.lists).toBeInstanceOf(mongoose.Types.ObjectId);
    expect(String(f.lists)).toBe(LIST_A);
    const m = one("list", "is", [LIST_A, LIST_B]);
    expect(m.lists.$in.map(String)).toEqual([LIST_A, LIST_B]);
    const n = one("list", "is_not", LIST_A);
    expect(n.lists.$nin.map(String)).toEqual([LIST_A]);
  });
  it("exists / not_exists", () => {
    expect(one("list", "exists")).toEqual({ "lists.0": { $exists: true } });
    expect(one("list", "not_exists")).toEqual({ "lists.0": { $exists: false } });
  });
});

describe("compileRules: email", () => {
  it("is / is_not compare the lowercased address exactly", () => {
    expect(one("email", "is", " Jane@Example.COM ")).toEqual({ email: "jane@example.com" });
    expect(one("email", "is_not", "jane@example.com")).toEqual({ email: { $ne: "jane@example.com" } });
  });
  it("contains / not_contains / ends_with", () => {
    expect(one("email", "contains", "jane").email.$regex.source).toBe("jane");
    expect(one("email", "not_contains", "+test").email.$not.source).toBe("\\+test");
    const e = one("email", "ends_with", "@Gmail.com");
    expect(e.email.$regex.source).toBe("@gmail\\.com$");
    expect(e.email.$regex.flags).toBe("i");
  });
});

describe("compileRules: names", () => {
  it("is / is_not are case-insensitive whole-value matches", () => {
    const f = one("firstName", "is", "Ann");
    expect(f.firstName.$regex.source).toBe("^Ann$");
    expect(f.firstName.$regex.flags).toBe("i");
    expect(one("firstName", "is_not", "Ann").firstName.$not.source).toBe("^Ann$");
  });
  it("contains / not_contains / ends_with", () => {
    expect(one("firstName", "contains", "nn").firstName.$regex.source).toBe("nn");
    expect(one("firstName", "not_contains", "nn").firstName.$not.source).toBe("nn");
    expect(one("lastName", "ends_with", "son").lastName.$regex.source).toBe("son$");
  });
  it("exists / not_exists treat empty strings as missing", () => {
    expect(one("firstName", "exists")).toEqual({ firstName: { $nin: [null, ""] } });
    expect(one("firstName", "not_exists")).toEqual({ firstName: { $in: [null, ""] } });
  });
});

describe("compileRules: numbers (orders, spent, emails_sent, opens, clicks)", () => {
  it("comparisons where 0 does not qualify are plain", () => {
    expect(one("orders", "gt", 0)).toEqual({ "stats.orders": { $gt: 0 } });
    expect(one("orders", "gte", 2)).toEqual({ "stats.orders": { $gte: 2 } });
    expect(one("spent", "lt", -1)).toEqual({ "stats.spent": { $lt: -1 } });
    expect(one("spent", "lte", -0.5)).toEqual({ "stats.spent": { $lte: -0.5 } });
    expect(one("emails_sent", "is", 3)).toEqual({ "stats.emailsSent": 3 });
    expect(one("opens", "is_not", 0)).toEqual({ "stats.opens": { $nin: [0, null] } });
  });
  it("comparisons where 0 qualifies also match contacts without the stat", () => {
    expect(one("orders", "lt", 1)).toEqual({ $or: [{ "stats.orders": { $lt: 1 } }, { "stats.orders": null }] });
    expect(one("spent", "lte", 100)).toEqual({ $or: [{ "stats.spent": { $lte: 100 } }, { "stats.spent": null }] });
    expect(one("clicks", "gte", 0)).toEqual({ $or: [{ "stats.clicks": { $gte: 0 } }, { "stats.clicks": null }] });
    expect(one("orders", "gt", -1)).toEqual({ $or: [{ "stats.orders": { $gt: -1 } }, { "stats.orders": null }] });
    expect(one("orders", "is", 0)).toEqual({ "stats.orders": { $in: [0, null] } });
    expect(one("orders", "is_not", 2)).toEqual({ "stats.orders": { $ne: 2 } });
  });
  it("numeric strings are accepted", () => {
    expect(one("spent", "gt", "49.5")).toEqual({ "stats.spent": { $gt: 49.5 } });
  });
});

describe("compileRules: dates (created_at, last_order_at, last_open_at, last_click_at, last_emailed_at)", () => {
  it("in_last_days / not_in_last_days", () => {
    const cutoff = new Date(NOW.getTime() - 30 * DAY);
    expect(one("last_order_at", "in_last_days", 30)).toEqual({ "stats.lastOrderAt": { $gte: cutoff } });
    expect(one("last_order_at", "not_in_last_days", "30")).toEqual({
      $or: [{ "stats.lastOrderAt": { $lt: cutoff } }, { "stats.lastOrderAt": null }],
    });
    // createdAt always exists, so no "or missing" branch
    expect(one("created_at", "not_in_last_days", 30)).toEqual({ createdAt: { $lt: cutoff } });
    expect(one("created_at", "in_last_days", 7)).toEqual({ createdAt: { $gte: new Date(NOW.getTime() - 7 * DAY) } });
  });
  it("before / after with a calendar date cover whole UTC days", () => {
    expect(one("created_at", "before", "2026-11-01")).toEqual({ createdAt: { $lt: new Date("2026-11-01T00:00:00.000Z") } });
    expect(one("created_at", "after", "2026-11-01")).toEqual({ createdAt: { $gte: new Date("2026-11-02T00:00:00.000Z") } });
  });
  it("before / after with a full timestamp are exact", () => {
    const t = "2026-11-01T10:30:00.000Z";
    expect(one("last_open_at", "before", t)).toEqual({ "stats.lastOpenAt": { $lt: new Date(t) } });
    expect(one("last_click_at", "after", t)).toEqual({ "stats.lastClickAt": { $gt: new Date(t) } });
  });
  it("exists / not_exists", () => {
    expect(one("last_order_at", "exists")).toEqual({ "stats.lastOrderAt": { $ne: null } });
    expect(one("last_emailed_at", "not_exists")).toEqual({ "stats.lastEmailedAt": null });
  });
});

describe("audience consent gate (no lists involved, so no DB)", () => {
  it("opted_in (default) only reaches subscribed contacts", async () => {
    expect(consentFilter()).toEqual({ status: "subscribed" });
    expect(await buildAudienceFilter({})).toEqual({ status: "subscribed" });
    expect(await buildAudienceFilter({ consentMode: "anything-else" })).toEqual({ status: "subscribed" });
  });

  it("all_eligible reaches subscribed + not_subscribed, never the suppressed statuses", async () => {
    const f = await buildAudienceFilter({ consentMode: "all_eligible" });
    expect(f).toEqual({ status: { $in: ["subscribed", "not_subscribed"] } });
    expect(f.status.$in).not.toContain("unsubscribed");
    expect(f.status.$in).not.toContain("bounced");
    expect(f.status.$in).not.toContain("complained");
  });

  it("categories and tags are a union, excludes are subtracted", async () => {
    const f = await buildAudienceFilter({ categories: ["newsletter", "order"], tags: ["vip"], excludeTags: ["test"] });
    expect(f).toEqual({
      $and: [
        { status: "subscribed" },
        { $or: [{ "sources.type": { $in: ["newsletter", "order"] } }, { tags: "vip" }] },
        { tags: { $nin: ["test"] } },
      ],
    });
  });

  it("rejects unknown categories and bad ids", async () => {
    await expect(buildAudienceFilter({ categories: ["facebook"] })).rejects.toThrow(SegmentRuleError);
    expect(() => normalizeAudience({ lists: ["abc"] })).toThrow(/Invalid list id/);
  });

  it("suppression addresses are stable, lowercase-insensitive hashes", () => {
    expect(suppressionAddress(" Jane@Example.com ")).toBe(suppressionAddress("jane@example.com"));
    expect(suppressionAddress("jane@example.com")).toMatch(/^[a-f0-9]{64}@erased\.invalid$/);
  });
});

describe("CSV import / export helpers (pure)", () => {
  it("parses BOM, CRLF, quoted commas, escaped quotes and line breaks inside quotes", () => {
    const text = '\uFEFFEmail,Name,Tags\r\n"a@example.com","Doe, Jane","vip; b2b"\r\nb@example.com,"Say ""hi""",x\r\n"c@example.com","multi\nline",\r\n\r\n';
    const { headers, rows, delimiter } = parseCsv(text);
    expect(delimiter).toBe(",");
    expect(headers).toEqual(["Email", "Name", "Tags"]);
    expect(rows).toEqual([
      ["a@example.com", "Doe, Jane", "vip; b2b"],
      ["b@example.com", 'Say "hi"', "x"],
      ["c@example.com", "multi\nline", ""],
    ]);
  });

  it("detects ; and tab delimiters, keeps ragged rows, skips blank lines, handles a missing final newline", () => {
    expect(parseCsv("email;first\nx@example.com;Al").rows).toEqual([["x@example.com", "Al"]]);
    expect(parseCsv("email\tfirst\n\nx@example.com\tAl\ny@example.com").rows).toEqual([["x@example.com", "Al"], ["y@example.com"]]);
    expect(parseCsv("email\rx@example.com\r").rows).toEqual([["x@example.com"]]);
  });

  it("respects maxRows and reports truncation", () => {
    const text = "email\n" + Array.from({ length: 10 }, (_, i) => `u${i}@example.com`).join("\n");
    const r = parseCsv(text, { maxRows: 4 });
    expect(r.rows.length).toBe(4);
    expect(r.truncated).toBe(true);
    expect(parseCsv(text, { maxRows: 10 }).truncated).toBe(false);
  });

  it("writes cells that round-trip, with a formula-injection guard", () => {
    const line = csvRow(["a@example.com", "Doe, Jane", 'say "hi"', "+1 555", "=SUM(A1)", null, 3]);
    expect(line).toBe(`a@example.com,"Doe, Jane","say ""hi""",'+1 555,'=SUM(A1),,3\r\n`);
    const back = parseCsv("h1,h2,h3,h4,h5,h6,h7\r\n" + line).rows[0];
    expect(back.map(unguard)).toEqual(["a@example.com", "Doe, Jane", 'say "hi"', "+1 555", "=SUM(A1)", "", "3"]);
  });

  it("prepareImportRows validates, de-duplicates (first wins), splits full names and tags", () => {
    const rows = [
      ["A@Example.com", "Ann Lee", "VIP;b2b"],
      ["not-an-email", "x", ""],
      ["", "y", ""],
      ["a@example.com", "Dup", ""],
      ["mailto:b@example.com", "Bo", "x, y |z"],
    ];
    const r = prepareImportRows(rows, { email: 0, fullName: 1, tags: 2 });
    expect(r.valid.map((v) => v.email)).toEqual(["a@example.com", "b@example.com"]);
    expect(r.valid[0]).toMatchObject({ row: 1, firstName: "Ann", lastName: "Lee", tags: ["vip", "b2b"] });
    expect(r.valid[1].tags).toEqual(["x", "y", "z"]);
    expect(r.invalid.map((i) => [i.row, i.reason])).toEqual([[2, "Not a valid email address"], [3, "Missing email"]]);
    expect(r.duplicates).toEqual([{ row: 4, email: "a@example.com" }]);
  });

  it("suggests a column mapping from common header names", () => {
    expect(suggestMapping(["E-mail Address", "First Name", "Surname", "Phone Number", "Tags"])).toEqual({ email: 0, firstName: 1, lastName: 2, phone: 3, tags: 4 });
    expect(suggestMapping(["Customer Name", "Work Email"])).toEqual({ fullName: 0, email: 1 });
    // the export's own headers map back
    expect(suggestMapping(["email", "first_name", "last_name", "phone", "status", "categories", "tags"])).toMatchObject({ email: 0, firstName: 1, lastName: 2, phone: 3, tags: 6 });
  });
});
