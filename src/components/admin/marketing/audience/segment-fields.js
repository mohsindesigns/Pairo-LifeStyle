// Segment rule vocabulary (fields + operators). Client-safe, no imports: the rule builder UI reads it
// and src/lib/marketing/segments.js (the compiler) re-exports it, so both always agree.
// kind decides which ops are valid and what the value looks like; path is the MarketingContact path.

const STRING_OPS = ["is", "is_not", "contains", "not_contains", "ends_with", "exists", "not_exists"];
const NUMBER_OPS = ["is", "is_not", "gt", "gte", "lt", "lte"];
const DATE_OPS = ["before", "after", "in_last_days", "not_in_last_days", "exists", "not_exists"];

export const SEGMENT_FIELDS = {
  status: { label: "Status", kind: "enum", path: "status", ops: ["is", "is_not"], options: "statuses", group: "Profile" },
  source: { label: "Category", kind: "enum", path: "sources.type", ops: ["is", "is_not"], options: "sources", group: "Profile" },
  tag: { label: "Tag", kind: "tag", path: "tags", ops: ["is", "is_not", "contains", "not_contains", "exists", "not_exists"], group: "Profile" },
  list: { label: "Static list", kind: "list", path: "lists", ops: ["is", "is_not", "exists", "not_exists"], group: "Profile" },
  email: { label: "Email", kind: "email", path: "email", ops: ["is", "is_not", "contains", "not_contains", "ends_with"], group: "Profile" },
  firstName: { label: "First name", kind: "string", path: "firstName", ops: STRING_OPS, group: "Profile" },
  lastName: { label: "Last name", kind: "string", path: "lastName", ops: STRING_OPS, group: "Profile" },
  created_at: { label: "Date added", kind: "date", path: "createdAt", ops: ["before", "after", "in_last_days", "not_in_last_days"], required: true, group: "Profile" },
  orders: { label: "Number of orders", kind: "number", path: "stats.orders", ops: NUMBER_OPS, group: "Orders" },
  spent: { label: "Total spent", kind: "number", path: "stats.spent", ops: NUMBER_OPS, money: true, group: "Orders" },
  last_order_at: { label: "Last order date", kind: "date", path: "stats.lastOrderAt", ops: DATE_OPS, group: "Orders" },
  emails_sent: { label: "Emails sent", kind: "number", path: "stats.emailsSent", ops: NUMBER_OPS, group: "Engagement" },
  opens: { label: "Email opens", kind: "number", path: "stats.opens", ops: NUMBER_OPS, group: "Engagement" },
  clicks: { label: "Email clicks", kind: "number", path: "stats.clicks", ops: NUMBER_OPS, group: "Engagement" },
  last_emailed_at: { label: "Last emailed", kind: "date", path: "stats.lastEmailedAt", ops: DATE_OPS, group: "Engagement" },
  last_open_at: { label: "Last opened an email", kind: "date", path: "stats.lastOpenAt", ops: DATE_OPS, group: "Engagement" },
  last_click_at: { label: "Last clicked an email", kind: "date", path: "stats.lastClickAt", ops: DATE_OPS, group: "Engagement" },
};

export const FIELD_GROUPS = ["Profile", "Orders", "Engagement"];

export const SEGMENT_OPS = {
  is: "is",
  is_not: "is not",
  contains: "contains",
  not_contains: "does not contain",
  ends_with: "ends with",
  gt: "is greater than",
  gte: "is at least",
  lt: "is less than",
  lte: "is at most",
  before: "is before",
  after: "is after",
  in_last_days: "is in the last",
  not_in_last_days: "is not in the last",
  exists: "is set",
  not_exists: "is not set",
};

/** Field-specific wording for a few ops (e.g. "has tag" reads better than "Tag is"). */
export const OP_LABELS_BY_KIND = {
  enum: { is: "is any of", is_not: "is none of" },
  tag: { is: "includes", is_not: "does not include", contains: "has a tag containing", not_contains: "has no tag containing", exists: "has any tag", not_exists: "has no tags" },
  list: { is: "is in", is_not: "is not in", exists: "is in any list", not_exists: "is in no list" },
  date: { exists: "has a date", not_exists: "never" },
};

export function opLabel(field, op) {
  const kind = SEGMENT_FIELDS[field]?.kind;
  return OP_LABELS_BY_KIND[kind]?.[op] || SEGMENT_OPS[op] || op;
}

/** Ops that take no value. */
export const VALUELESS_OPS = ["exists", "not_exists"];
