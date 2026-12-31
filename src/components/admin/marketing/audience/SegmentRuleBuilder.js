"use client";

// Visual editor for segment rules { match: "all"|"any", conditions: [{ field, op, value }] }.
// Reusable: <SegmentRuleBuilder value={rules} onChange={setRules} lists={staticLists} tags={knownTags} />
// The vocabulary comes from segment-fields.js, the same module the server compiler uses.
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/admin/marketing/ui";
import { SOURCES, SOURCE_TYPES, CONTACT_STATUSES, CONTACT_STATUS_LABELS } from "@/lib/marketing/sources";
import { SEGMENT_FIELDS, FIELD_GROUPS, VALUELESS_OPS, opLabel } from "./segment-fields";
import { TagInput, money } from "./shared";
import { useMoney } from "@/lib/useStoreCurrency";
import Select from "@/components/ui/Select";
import DatePicker from "@/components/ui/DatePicker";

export const EMPTY_RULES = { match: "all", conditions: [] };

function defaultValue(field, op) {
  const kind = SEGMENT_FIELDS[field]?.kind;
  if (VALUELESS_OPS.includes(op)) return undefined;
  if (kind === "enum") return [];
  if (kind === "tag" && (op === "is" || op === "is_not")) return [];
  return "";
}

export function newCondition(field = "source") {
  const op = SEGMENT_FIELDS[field].ops[0];
  return { field, op, value: defaultValue(field, op) };
}

/** true when a condition has everything it needs (incomplete ones are left out of previews and block saving). */
export function isComplete(c) {
  const def = SEGMENT_FIELDS[c?.field];
  if (!def || !def.ops.includes(c.op)) return false;
  if (VALUELESS_OPS.includes(c.op)) return true;
  if (Array.isArray(c.value)) return c.value.length > 0;
  if (def.kind === "number") return c.value !== "" && c.value !== null && c.value !== undefined && Number.isFinite(Number(c.value));
  if (def.kind === "date" && (c.op === "in_last_days" || c.op === "not_in_last_days")) return Number.isInteger(Number(c.value)) && Number(c.value) >= 1;
  return String(c.value ?? "").trim() !== "";
}

/** Only the complete conditions, stripped to { field, op, value } (what the API stores and compiles). */
export function cleanRules(rules) {
  const r = rules || EMPTY_RULES;
  return {
    match: r.match === "any" ? "any" : "all",
    conditions: (r.conditions || []).filter(isComplete).map((c) => {
      const out = { field: c.field, op: c.op };
      if (!VALUELESS_OPS.includes(c.op)) {
        const kind = SEGMENT_FIELDS[c.field].kind;
        out.value = kind === "number" || (kind === "date" && c.op.endsWith("_days")) ? Number(c.value) : c.value;
      }
      return out;
    }),
  };
}

/** Short human text for one condition, e.g. "Category is any of Contact page leads". */
export function describeCondition(c, lists = [], currency = "USD") {
  const def = SEGMENT_FIELDS[c.field];
  if (!def) return String(c.field);
  const op = opLabel(c.field, c.op);
  if (VALUELESS_OPS.includes(c.op)) return `${def.label} ${op}`;
  let v = c.value;
  if (def.kind === "enum") {
    const labels = (Array.isArray(v) ? v : [v]).map((x) => (def.options === "statuses" ? CONTACT_STATUS_LABELS[x] : SOURCES[x]?.label) || x);
    v = labels.join(", ");
  } else if (def.kind === "list") {
    v = (Array.isArray(v) ? v : [v]).map((id) => lists.find((l) => l._id === id)?.name || "a deleted list").join(", ");
  } else if (def.kind === "tag" && Array.isArray(v)) v = v.join(", ");
  else if (def.kind === "date" && c.op.endsWith("_days")) v = `${v} day${Number(v) === 1 ? "" : "s"}`;
  else if (def.kind === "date" && v) v = new Date(String(v).length === 10 ? `${v}T00:00:00Z` : v).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric", timeZone: String(v).length === 10 ? "UTC" : undefined });
  else if (def.money) v = money(v, currency);
  return `${def.label} ${op} ${v}`;
}

function ValueInput({ cond, onChange, lists, tags, idx }) {
  const { symbol } = useMoney();
  const def = SEGMENT_FIELDS[cond.field];
  const label = `Value for condition ${idx + 1}`;
  if (!def || VALUELESS_OPS.includes(cond.op)) return <span className="mk-muted" style={{ paddingTop: 8 }}>&nbsp;</span>;

  if (def.kind === "enum") {
    const opts = def.options === "statuses" ? CONTACT_STATUSES.map((s) => [s, CONTACT_STATUS_LABELS[s]]) : SOURCE_TYPES.map((t) => [t, SOURCES[t].label]);
    const val = Array.isArray(cond.value) ? cond.value : cond.value ? [cond.value] : [];
    return (
      <div className="mka-multi" role="group" aria-label={label}>
        {opts.map(([k, l]) => (
          <button
            key={k}
            type="button"
            className="mka-multi-opt"
            aria-pressed={val.includes(k)}
            onClick={() => onChange(val.includes(k) ? val.filter((x) => x !== k) : [...val, k])}
          >
            {l}
          </button>
        ))}
      </div>
    );
  }
  if (def.kind === "list") {
    return (
      <Select className="mk-select" aria-label={label} value={Array.isArray(cond.value) ? cond.value[0] || "" : cond.value || ""} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose a list…</option>
        {lists.map((l) => (
          <option key={l._id} value={l._id}>
            {l.name}
          </option>
        ))}
      </Select>
    );
  }
  if (def.kind === "tag" && (cond.op === "is" || cond.op === "is_not")) {
    return <TagInput id={`cond-${idx}-tags`} ariaLabel={label} value={Array.isArray(cond.value) ? cond.value : []} onChange={onChange} suggestions={tags} placeholder="Type a tag…" />;
  }
  if (def.kind === "number") {
    return (
      <div className="mka-inline">
        {def.money && <span className="mka-unit">{symbol.trim()}</span>}
        <input
          className="mk-input"
          type="number"
          inputMode="decimal"
          step={def.money ? "0.01" : "1"}
          aria-label={label}
          value={cond.value ?? ""}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    );
  }
  if (def.kind === "date") {
    if (cond.op === "in_last_days" || cond.op === "not_in_last_days") {
      return (
        <div className="mka-inline">
          <input className="mk-input" type="number" min="1" step="1" inputMode="numeric" aria-label={label} value={cond.value ?? ""} onChange={(e) => onChange(e.target.value)} />
          <span className="mka-unit">days</span>
        </div>
      );
    }
    return <DatePicker className="mk-input" aria-label={label} value={cond.value ?? ""} onChange={(e) => onChange(e.target.value)} />;
  }
  return (
    <input
      className="mk-input"
      type="text"
      aria-label={label}
      value={cond.value ?? ""}
      placeholder={def.kind === "email" && cond.op === "ends_with" ? "@company.com" : ""}
      maxLength={200}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export default function SegmentRuleBuilder({ value = EMPTY_RULES, onChange, lists = [], tags = [], showErrors = false }) {
  const rules = { match: value?.match === "any" ? "any" : "all", conditions: value?.conditions || [] };
  const set = (patch) => onChange?.({ ...rules, ...patch });
  const setCond = (i, next) => set({ conditions: rules.conditions.map((c, j) => (j === i ? next : c)) });

  return (
    <div className="mka-form">
      <div className="mka-match">
        <span>Contacts who match</span>
        <div className="mk-seg" role="group" aria-label="Match">
          <button type="button" className="mk-seg-btn" aria-pressed={rules.match === "all"} onClick={() => set({ match: "all" })}>
            all
          </button>
          <button type="button" className="mk-seg-btn" aria-pressed={rules.match === "any"} onClick={() => set({ match: "any" })}>
            any
          </button>
        </div>
        <span>of these conditions</span>
      </div>

      <div className="mka-conds">
        {rules.conditions.map((c, i) => {
          const def = SEGMENT_FIELDS[c.field];
          const invalid = showErrors && !isComplete(c);
          return (
            <div key={i} className="mka-form" style={{ gap: 8 }}>
              {i > 0 && (
                <div className="mka-cond-join" aria-hidden="true">
                  <span className="mka-cond-join-label">{rules.match === "all" ? "and" : "or"}</span>
                </div>
              )}
              <div className="mka-cond" data-invalid={invalid || undefined}>
                <Select
                  className="mk-select"
                  aria-label={`Field for condition ${i + 1}`}
                  value={c.field}
                  onChange={(e) => {
                    const field = e.target.value;
                    const op = SEGMENT_FIELDS[field].ops.includes(c.op) && SEGMENT_FIELDS[field].kind === def?.kind ? c.op : SEGMENT_FIELDS[field].ops[0];
                    setCond(i, { field, op, value: SEGMENT_FIELDS[field].kind === def?.kind && op === c.op ? c.value : defaultValue(field, op) });
                  }}
                >
                  {FIELD_GROUPS.map((g) => (
                    <optgroup key={g} label={g}>
                      {Object.entries(SEGMENT_FIELDS)
                        .filter(([, d]) => d.group === g)
                        .map(([k, d]) => (
                          <option key={k} value={k}>
                            {d.label}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </Select>
                <Select
                  className="mk-select"
                  aria-label={`Operator for condition ${i + 1}`}
                  value={c.op}
                  onChange={(e) => {
                    const op = e.target.value;
                    const keep = !VALUELESS_OPS.includes(op) && !VALUELESS_OPS.includes(c.op) && Array.isArray(c.value) === Array.isArray(defaultValue(c.field, op)) && !(def?.kind === "date" && op.endsWith("_days") !== c.op.endsWith("_days"));
                    setCond(i, { ...c, op, value: keep ? c.value : defaultValue(c.field, op) });
                  }}
                >
                  {(def?.ops || []).map((op) => (
                    <option key={op} value={op}>
                      {opLabel(c.field, op)}
                    </option>
                  ))}
                </Select>
                <div className="mka-cond-value">
                  <ValueInput cond={c} idx={i} lists={lists} tags={tags} onChange={(v) => setCond(i, { ...c, value: v })} />
                  {invalid && (
                    <span className="mk-field-error" role="alert">
                      Finish this condition or remove it.
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="mk-iconbtn"
                  aria-label={`Remove condition ${i + 1}`}
                  title="Remove"
                  onClick={() => set({ conditions: rules.conditions.filter((_, j) => j !== i) })}
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div>
        <Button icon={Plus} onClick={() => set({ conditions: [...rules.conditions, newCondition(rules.conditions.length ? "tag" : "source")] })} disabled={rules.conditions.length >= 50}>
          Add condition
        </Button>
      </div>
    </div>
  );
}
