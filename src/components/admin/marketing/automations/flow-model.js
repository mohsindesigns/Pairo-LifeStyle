// Pure, client-safe helpers for automation flows: vocabularies, labels, the flat <-> tree
// conversion used by the visual editor, wait-time maths and validation. No imports, so the
// engine (src/lib/marketing/automations.js), the API routes and the React editor share one copy.
//
// Storage format (EmailAutomation.steps): a flat array of { id, type, name, config, next, yes, no }.
// steps[0] is the entry point. A condition ends its sequence and points at the first step of its
// Yes / No branches; branches never merge again (like Klaviyo flows). An exit step ends its path.
//
// Editor format: a sequence is an array of nodes { id, type, name, config }; a condition node also
// carries `yes: Node[]` and `no: Node[]` and is always the last node of its sequence.

export const TRIGGERS = {
  "contact.subscribed": {
    label: "Subscribes to email",
    short: "Subscribed",
    description: "Someone opts in to marketing email: newsletter form, checkout or sign-up checkbox, or the preferences page.",
    filters: ["categories"],
  },
  "contact.created": {
    label: "New contact is added",
    short: "New contact",
    description: "A new address is captured from any form, sign-up or order (optionally only from some categories).",
    filters: ["categories"],
  },
  "source.added": {
    label: "Joins a category",
    short: "Joins a category",
    description: "A contact is added to a category, for example a contact-page lead or a custom jacket enquiry.",
    filters: ["categories"],
  },
  "order.placed": {
    label: "Places an order",
    short: "Order placed",
    description: "A customer places an order (every order, or only their first).",
    filters: ["firstOrderOnly"],
  },
  "cart.abandoned": {
    label: "Abandons checkout",
    short: "Checkout abandoned",
    description: "Someone enters their email at checkout and leaves without paying.",
    filters: [],
  },
  "tag.added": {
    label: "Gets a tag",
    short: "Tag added",
    description: "A tag is added to a contact, by an admin, an import or another automation.",
    filters: ["tag"],
  },
  inactivity: {
    label: "Has not ordered for a while",
    short: "Inactive buyer",
    description: "A past buyer has not placed an order for a number of days. Checked once a day.",
    filters: ["days"],
  },
  manual: {
    label: "Added by an admin",
    short: "Manual",
    description: "You enrol a list or a segment by hand from the Enrollments tab.",
    filters: [],
  },
};

export const TRIGGER_TYPES = Object.keys(TRIGGERS);

export const STEP_TYPES = {
  email: { label: "Email", description: "Send an email" },
  wait: { label: "Wait", description: "Pause for a time, or until a day and time" },
  condition: { label: "Condition", description: "Split into Yes and No paths" },
  action: { label: "Action", description: "Tag the contact or change their lists" },
  exit: { label: "Exit", description: "End the flow on this path" },
};

export const CONDITIONS = {
  opened: { label: "Opened an email", needsValue: false, needsEmail: true },
  clicked: { label: "Clicked a link in an email", needsValue: false, needsEmail: true },
  has_tag: { label: "Has a tag", needsValue: "tag" },
  in_category: { label: "Is in a category", needsValue: "category" },
  in_list: { label: "Is on a list", needsValue: "list" },
  ordered_since_enrollment: { label: "Placed an order since entering this flow", needsValue: false },
  status: { label: "Email status is", needsValue: "status" },
};

export const ACTIONS = {
  add_tag: { label: "Add a tag", needsValue: "tag" },
  remove_tag: { label: "Remove a tag", needsValue: "tag" },
  add_to_list: { label: "Add to a list", needsValue: "list" },
  remove_from_list: { label: "Remove from a list", needsValue: "list" },
};

export const WAIT_UNITS = { minutes: 60e3, hours: 3600e3, days: 86400e3 };
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const DEFAULT_TIMEZONE = "America/New_York";
export const MAX_WAIT_DAYS = 365;
export const MAX_STEPS = 60;

export const EXIT_REASONS = {
  completed: "Reached the end of the flow",
  exit_step: "Reached an Exit step",
  goal_reached: "Placed an order (goal reached)",
  recovered: "Their checkout was completed or closed",
  cart_changed: "Their checkout now uses another email address",
  unsubscribed: "Unsubscribed",
  bounced: "Email bounced",
  complained: "Marked an email as spam",
  not_subscribed: "No marketing consent for this flow",
  contact_deleted: "Contact was deleted",
  step_removed: "Their step was removed from the flow",
  automation_deleted: "Flow was deleted",
  removed_by_admin: "Removed by an admin",
  too_many_steps: "Stopped: too many steps in one run",
  error: "Stopped after repeated errors",
};

/** Flows that stop for a person as soon as they place an order. */
export const GOAL_TRIGGERS = ["cart.abandoned", "inactivity"];

export function effectiveGoal(automation) {
  if (automation?.goal && automation.goal !== "none") return automation.goal;
  return GOAL_TRIGGERS.includes(automation?.trigger?.type) ? "order_placed" : "none";
}

export function newStepId() {
  const rand = Math.random().toString(36).slice(2, 8);
  return `s_${Date.now().toString(36).slice(-4)}${rand}`;
}

// ───────────────────────── flat <-> tree ─────────────────────────

/** Flat steps -> editor tree. Unreachable or cyclic steps are dropped. */
export function stepsToTree(steps) {
  const list = Array.isArray(steps) ? steps : [];
  const byId = new Map(list.filter((s) => s && s.id).map((s) => [s.id, s]));
  const seen = new Set();
  const build = (startId) => {
    const seq = [];
    let id = startId;
    while (id && byId.has(id) && !seen.has(id)) {
      seen.add(id);
      const s = byId.get(id);
      const node = { id: s.id, type: s.type, name: s.name || "", config: s.config || {} };
      if (s.type === "condition") {
        node.yes = build(s.yes);
        node.no = build(s.no);
        seq.push(node);
        break;
      }
      seq.push(node);
      if (s.type === "exit") break;
      id = s.next;
    }
    return seq;
  };
  return list.length ? build(list[0].id) : [];
}

/** Editor tree -> flat steps (pre-order, so steps[0] is the entry point). */
export function treeToSteps(seq) {
  const out = [];
  const walk = (nodes) => {
    (nodes || []).forEach((n, i) => {
      const isCond = n.type === "condition";
      const isEnd = isCond || n.type === "exit";
      out.push({
        id: n.id,
        type: n.type,
        name: n.name || "",
        config: n.config || {},
        next: isEnd ? null : nodes[i + 1]?.id || null,
        yes: isCond ? n.yes?.[0]?.id || null : null,
        no: isCond ? n.no?.[0]?.id || null : null,
      });
      if (isCond) {
        walk(n.yes);
        walk(n.no);
      }
    });
  };
  walk(seq);
  return out;
}

/** Every node of a tree, depth first. */
export function flattenTree(seq, out = []) {
  for (const n of seq || []) {
    out.push(n);
    if (n.type === "condition") {
      flattenTree(n.yes, out);
      flattenTree(n.no, out);
    }
  }
  return out;
}

export function countSteps(seq) {
  return flattenTree(seq).length;
}

// ───────────────────────── waits ─────────────────────────

function zonedParts(date, tz) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const p = {};
  for (const part of dtf.formatToParts(date)) p[part.type] = part.value;
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour % 24, mm: +p.minute, ss: +p.second };
}

function tzOffsetMs(date, tz) {
  const p = zonedParts(date, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Wall-clock time in `tz` -> UTC instant. */
export function zonedTimeToUtc(y, m, d, hh, mm, tz) {
  const guess = Date.UTC(y, m - 1, d, hh, mm, 0);
  const off1 = tzOffsetMs(new Date(guess), tz);
  let t = guess - off1;
  const off2 = tzOffsetMs(new Date(t), tz);
  if (off2 !== off1) t = guess - off2;
  return new Date(t);
}

export function isValidTimezone(tz) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function parseTime(str) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(str || "").trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh > 23 || mm > 59) return null;
  return { hh, mm };
}

/** When a wait that starts at `from` ends. Returns a Date (never earlier than `from`). */
export function computeWaitUntil(config, from = new Date()) {
  const c = config || {};
  const start = from instanceof Date ? from : new Date(from);
  if (c.mode === "until") {
    const days = (Array.isArray(c.weekdays) ? c.weekdays : []).map(Number).filter((d) => d >= 0 && d <= 6);
    const t = parseTime(c.time);
    const tz = isValidTimezone(c.timezone) ? c.timezone : DEFAULT_TIMEZONE;
    if (!days.length || !t) return start;
    const p = zonedParts(start, tz);
    for (let i = 0; i <= 8; i++) {
      const day = new Date(Date.UTC(p.y, p.m - 1, p.d + i));
      if (!days.includes(day.getUTCDay())) continue;
      const cand = zonedTimeToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), t.hh, t.mm, tz);
      if (cand.getTime() > start.getTime()) return cand;
    }
    return start;
  }
  const amount = Number(c.amount);
  const unit = WAIT_UNITS[c.unit] ? c.unit : "days";
  if (!Number.isFinite(amount) || amount <= 0) return start;
  const ms = Math.min(amount * WAIT_UNITS[unit], MAX_WAIT_DAYS * WAIT_UNITS.days);
  return new Date(start.getTime() + ms);
}

function plural(n, word) {
  return `${n} ${word}${Number(n) === 1 ? "" : "s"}`;
}

export function describeWait(config) {
  const c = config || {};
  if (c.mode === "until") {
    const days = (c.weekdays || []).map(Number).sort((a, b) => a - b);
    const dayText = days.length === 7 ? "any day" : days.length ? days.map((d) => WEEKDAYS[d]).join(", ") : "a day";
    const tz = c.timezone || DEFAULT_TIMEZONE;
    return `Wait until ${dayText} at ${c.time || "--:--"} (${tz.split("/").pop().replace(/_/g, " ")})`;
  }
  const amount = Number(c.amount);
  if (!Number.isFinite(amount) || amount <= 0) return "Wait (not set)";
  const unit = (WAIT_UNITS[c.unit] ? c.unit : "days").replace(/s$/, "");
  return `Wait ${plural(amount, unit)}`;
}

// ───────────────────────── labels ─────────────────────────

export function describeTrigger(trigger, { categoryLabel = (t) => t } = {}) {
  const t = trigger || {};
  const def = TRIGGERS[t.type];
  if (!def) return "No trigger yet";
  const c = t.config || {};
  switch (t.type) {
    case "contact.created":
    case "contact.subscribed":
    case "source.added": {
      const cats = Array.isArray(c.categories) ? c.categories.filter(Boolean) : [];
      if (!cats.length) return t.type === "source.added" ? "Joins any category" : def.label;
      return `${def.label}: ${cats.map(categoryLabel).join(", ")}`;
    }
    case "order.placed":
      return c.firstOrderOnly ? "Places their first order" : "Places any order";
    case "tag.added":
      return c.tag ? `Gets the tag “${c.tag}”` : "Gets a tag (not set)";
    case "inactivity":
      return Number(c.days) > 0 ? `No order for ${plural(Number(c.days), "day")}` : "No order for (not set)";
    default:
      return def.label;
  }
}

export function describeStep(step, { categoryLabel = (t) => t, listName = (id) => "a list" } = {}) {
  const c = step?.config || {};
  switch (step?.type) {
    case "email":
      return c.subject ? c.subject : "Email (no subject yet)";
    case "wait":
      return describeWait(c);
    case "condition": {
      const def = CONDITIONS[c.kind];
      if (!def) return "Condition (not set)";
      if (c.kind === "has_tag") return `Has the tag “${c.value || "…"}”?`;
      if (c.kind === "in_category") return `Is in ${c.value ? categoryLabel(c.value) : "…"}?`;
      if (c.kind === "in_list") return `Is on ${c.value ? listName(c.value) : "a list"}?`;
      if (c.kind === "status") return `Email status is ${String(c.value || "…").replace(/_/g, " ")}?`;
      if (c.kind === "opened") return "Opened the previous email?";
      if (c.kind === "clicked") return "Clicked in the previous email?";
      return `${def.label}?`;
    }
    case "action": {
      const def = ACTIONS[c.action];
      if (!def) return "Action (not set)";
      const v = def.needsValue === "list" ? (c.value ? listName(c.value) : "…") : c.value ? `“${c.value}”` : "…";
      return `${def.label}: ${v}`;
    }
    case "exit":
      return "Exit the flow";
    default:
      return "Unknown step";
  }
}

// ───────────────────────── validation ─────────────────────────

/** True when an email step has something to send (blocks other than the footer, or a template). */
export function emailHasContent(config) {
  const c = config || {};
  if (c.templateId) return true;
  const blocks = Array.isArray(c.blocks) ? c.blocks : [];
  return blocks.some((b) => b && b.type && b.type !== "footer" && b.type !== "spacer" && b.type !== "divider");
}

/**
 * Validates a flow. Returns { ok, errors, warnings, byStep } where errors block activation and
 * warnings are advice. Every issue: { stepId|null, field|null, message }.
 * `structural` errors (broken pointers, cycles) are always reported; content errors too, the
 * caller decides whether they block (activation) or are shown as badges (draft saves).
 */
export function validateFlow(automation) {
  const errors = [];
  const warnings = [];
  const byStep = {};
  const add = (list, stepId, field, message) => {
    const issue = { stepId: stepId || null, field: field || null, message };
    list.push(issue);
    if (stepId) {
      byStep[stepId] = byStep[stepId] || { errors: [], warnings: [] };
      byStep[stepId][list === errors ? "errors" : "warnings"].push(message);
    }
  };

  const a = automation || {};
  const trigger = a.trigger || {};
  const steps = Array.isArray(a.steps) ? a.steps : [];

  // Trigger
  if (!trigger.type || !TRIGGERS[trigger.type]) {
    add(errors, null, "trigger", "Choose what starts this flow (the trigger).");
  } else {
    const c = trigger.config || {};
    if (trigger.type === "tag.added" && !String(c.tag || "").trim()) add(errors, null, "trigger", "Pick the tag that starts this flow.");
    if (trigger.type === "inactivity") {
      const d = Number(c.days);
      if (!Number.isFinite(d) || d < 1 || d > 3650) add(errors, null, "trigger", "Set how many days without an order (1 to 3650).");
    }
  }
  if (a.goal === "order_placed" && trigger.type === "order.placed") {
    add(errors, null, "goal", "A flow started by an order cannot also stop when an order is placed.");
  }
  if (a.consentMode === "all_eligible") {
    add(warnings, null, "consentMode", "This flow also emails people who never opted in to marketing. Only use it for messages they would expect.");
  }

  // Structure
  if (!steps.length) {
    add(errors, null, "steps", "Add at least one step.");
    return { ok: errors.length === 0, errors, warnings, byStep };
  }
  if (steps.length > MAX_STEPS) add(errors, null, "steps", `A flow can have at most ${MAX_STEPS} steps.`);
  const ids = new Set();
  for (const s of steps) {
    if (!s || !s.id) {
      add(errors, null, "steps", "A step is missing its id.");
      continue;
    }
    if (ids.has(s.id)) add(errors, s.id, "id", "Two steps share the same id.");
    ids.add(s.id);
    if (!STEP_TYPES[s.type]) add(errors, s.id, "type", `Unknown step type “${s.type}”.`);
  }
  const parents = new Map();
  for (const s of steps) {
    const ptrs = s.type === "condition" ? [s.yes, s.no] : s.type === "exit" ? [] : [s.next];
    for (const p of ptrs) {
      if (!p) continue;
      if (!ids.has(p)) add(errors, s.id, "next", "Points to a step that does not exist.");
      else parents.set(p, (parents.get(p) || 0) + 1);
    }
  }
  if (parents.get(steps[0].id)) add(errors, steps[0].id, "next", "The flow loops back to its first step.");
  for (const [id, n] of parents) if (n > 1) add(errors, id, "next", "Two paths lead into the same step.");
  const reachable = new Set(flattenTree(stepsToTree(steps)).map((n) => n.id));
  for (const s of steps) if (s?.id && !reachable.has(s.id)) add(errors, s.id, "next", "This step can never be reached.");

  // Content, walking each path so conditions know which emails came before them.
  const walk = (seq, ctx) => {
    let emailsBefore = ctx.emailsBefore;
    let waitedSinceEmail = ctx.waitedSinceEmail;
    seq.forEach((n, i) => {
      const c = n.config || {};
      if (n.type === "email") {
        if (!String(c.subject || "").trim()) add(errors, n.id, "subject", "Add a subject line.");
        else if (String(c.subject).length > 200) add(errors, n.id, "subject", "Keep the subject under 200 characters.");
        if (!emailHasContent(c)) add(errors, n.id, "blocks", "Design the email: it has no content yet.");
        emailsBefore += 1;
        waitedSinceEmail = false;
      } else if (n.type === "wait") {
        if (c.mode === "until") {
          const days = Array.isArray(c.weekdays) ? c.weekdays.filter((d) => Number(d) >= 0 && Number(d) <= 6) : [];
          if (!days.length) add(errors, n.id, "weekdays", "Pick at least one day.");
          if (!parseTime(c.time)) add(errors, n.id, "time", "Set a time like 09:30.");
          if (c.timezone && !isValidTimezone(c.timezone)) add(errors, n.id, "timezone", "Unknown time zone.");
        } else {
          const amt = Number(c.amount);
          const unit = WAIT_UNITS[c.unit] ? c.unit : "days";
          if (!Number.isFinite(amt) || amt <= 0) add(errors, n.id, "amount", "Set how long to wait.");
          else if (amt * WAIT_UNITS[unit] > MAX_WAIT_DAYS * WAIT_UNITS.days) add(errors, n.id, "amount", `Waits are limited to ${MAX_WAIT_DAYS} days.`);
        }
        if (i === seq.length - 1) add(warnings, n.id, null, "Nothing happens after this wait, so it has no effect.");
        waitedSinceEmail = true;
      } else if (n.type === "condition") {
        const def = CONDITIONS[c.kind];
        if (!def) add(errors, n.id, "kind", "Choose what to check.");
        else {
          if (def.needsValue && !String(c.value || "").trim()) add(errors, n.id, "value", `Choose the ${def.needsValue} to check.`);
          if (def.needsEmail) {
            if (!emailsBefore) add(errors, n.id, "kind", "There is no email before this check on this path.");
            else if (!waitedSinceEmail) add(warnings, n.id, null, "Add a wait before this check so people have time to open the email.");
          }
        }
        walk(n.yes || [], { emailsBefore, waitedSinceEmail });
        walk(n.no || [], { emailsBefore, waitedSinceEmail });
      } else if (n.type === "action") {
        const def = ACTIONS[c.action];
        if (!def) add(errors, n.id, "action", "Choose an action.");
        else if (!String(c.value || "").trim()) add(errors, n.id, "value", `Choose the ${def.needsValue}.`);
      }
    });
  };
  const tree = stepsToTree(steps);
  walk(tree, { emailsBefore: 0, waitedSinceEmail: false });
  if (!flattenTree(tree).some((n) => n.type === "email")) add(warnings, null, "steps", "This flow sends no email.");

  return { ok: errors.length === 0, errors, warnings, byStep };
}

/**
 * For each step removed between two versions of a flow, the step that people sitting on it
 * should move to: the first surviving step found after it in the old flow (null when nothing
 * after it survives). Returns { [removedId]: survivorId | null }.
 */
export function computeStepRedirects(oldSteps, newSteps) {
  const survivors = new Set((newSteps || []).map((s) => s.id));
  const byId = new Map((oldSteps || []).map((s) => [s.id, s]));
  const out = {};
  for (const s of oldSteps || []) {
    if (survivors.has(s.id)) continue;
    const queue = [s.type === "condition" ? s.yes : s.next, s.type === "condition" ? s.no : null].filter(Boolean);
    const seen = new Set([s.id]);
    let found = null;
    while (queue.length && !found) {
      const id = queue.shift();
      if (seen.has(id)) continue;
      seen.add(id);
      if (survivors.has(id)) {
        found = id;
        break;
      }
      const o = byId.get(id);
      if (!o) continue;
      if (o.type === "condition") queue.push(...[o.yes, o.no].filter(Boolean));
      else if (o.type !== "exit" && o.next) queue.push(o.next);
    }
    out[s.id] = found;
  }
  return out;
}

/** Normalises client input into clean flat steps (drops unknown fields, trims strings). */
export function sanitizeSteps(steps) {
  if (!Array.isArray(steps)) return [];
  return steps.slice(0, MAX_STEPS * 2).map((s) => ({
    id: String(s?.id || "").slice(0, 64),
    type: String(s?.type || ""),
    name: String(s?.name || "").slice(0, 120),
    config: s?.config && typeof s.config === "object" && !Array.isArray(s.config) ? s.config : {},
    next: s?.next ? String(s.next).slice(0, 64) : null,
    yes: s?.yes ? String(s.yes).slice(0, 64) : null,
    no: s?.no ? String(s.no).slice(0, 64) : null,
  }));
}
