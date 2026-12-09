"use client";

// Display rules tab: where the form shows, when it opens, who sees it and how often.

import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { Card, Field, Notice } from "@/components/admin/marketing/ui";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { useSiteData } from "@/context/SiteContext";
import { normalizePopupPath } from "@/lib/popup-pages";
import { COUNTRIES } from "@/lib/countries";
import { DEVICES, TRIGGERS, FREQUENCIES, parseUtmRule } from "@/lib/signupForms/defaults";
import { describeRules } from "@/lib/signupForms/rules";
import DatePicker from "@/components/ui/DatePicker";

// Stored as ISO instants; the picker works in local "YYYY-MM-DD" days ("run until" = end of that day).
const toDay = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const fromDay = (day, endOfDay) => {
  if (!day) return null;
  const [y, m, dd] = day.split("-").map(Number);
  return (endOfDay ? new Date(y, m - 1, dd, 23, 59, 59) : new Date(y, m - 1, dd, 0, 0, 0)).toISOString();
};

const QUICK = [
  ["Home", "/"],
  ["Shop", "/shop/*"],
  ["All product pages", "/product/*"],
  ["All collections", "/collections/*"],
  ["Blog", "/blog/*"],
];

function Num({ value, onChange, min = 0, max = 999, label }) {
  return (
    <input
      type="number"
      className="mk-input mk-input--sm mkfo-num"
      min={min}
      max={max}
      value={value ?? ""}
      aria-label={label}
      onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))}
    />
  );
}

function Radio({ name, checked, onChange, children }) {
  return (
    <label className="mkfo-check">
      <input type="radio" name={name} checked={checked} onChange={onChange} />
      <span className="mkfo-inline">{children}</span>
    </label>
  );
}

function PagePicker({ paths, onChange }) {
  const site = useSiteData();
  const [text, setText] = useState("");
  const suggestions = useMemo(() => {
    const out = [
      ...QUICK.map(([label, path]) => ({ label, path })),
      ...(site?._dbPages || []).map((p) => ({ label: p.title, path: `/${p.slug}` })),
      ...(site?._dbCategories || []).map((c) => ({ label: c.name, path: `/collections/${c.slug}` })),
    ];
    const q = text.trim().toLowerCase();
    if (!q) return [];
    return out.filter((s) => s.label?.toLowerCase().includes(q) || s.path.includes(q)).slice(0, 8);
  }, [site, text]);
  const add = (raw) => {
    const p = normalizePopupPath(raw);
    if (p && !paths.includes(p)) onChange([...paths, p]);
    setText("");
  };
  return (
    <div className="mk-stack" style={{ gap: 8 }}>
      {paths.length > 0 && (
        <div className="mkfo-chips">
          {paths.map((p) => (
            <span key={p} className="mkfo-chip">
              {p}
              <button type="button" aria-label={`Remove ${p}`} onClick={() => onChange(paths.filter((x) => x !== p))}>
                <X aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div>
        <input
          className="mk-input"
          value={text}
          placeholder="Search pages or type a path, e.g. /blog/* then Enter"
          aria-label="Add a page"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (text.trim()) add(text);
            }
          }}
        />
        {suggestions.length > 0 && (
          <ul className="mkfo-suggest">
            {suggestions.map((s) => (
              <li key={`${s.label}-${s.path}`}>
                <button type="button" onClick={() => add(s.path)}>
                  {s.label} <span className="mk-muted">{s.path}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="mkfo-quick">
        Quick add:
        {QUICK.map(([label, path]) => (
          <button key={path} type="button" className="mkfo-linkbtn" onClick={() => add(path)}>
            {label}
          </button>
        ))}
      </div>
      <p className="mk-field-hint" style={{ margin: 0 }}>A path ending in /* also covers every page under it.</p>
    </div>
  );
}

function CountryPicker({ codes, onChange }) {
  const [text, setText] = useState("");
  const matches = useMemo(() => {
    const q = text.trim().toLowerCase();
    if (!q) return [];
    return COUNTRIES.filter((c) => !codes.includes(c.code) && (c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q)).slice(0, 8);
  }, [text, codes]);
  const name = (code) => COUNTRIES.find((c) => c.code === code)?.name || code;
  return (
    <div className="mk-stack" style={{ gap: 8 }}>
      {codes.length > 0 && (
        <div className="mkfo-chips">
          {codes.map((c) => (
            <span key={c} className="mkfo-chip">
              {name(c)}
              <button type="button" aria-label={`Remove ${name(c)}`} onClick={() => onChange(codes.filter((x) => x !== c))}>
                <X aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div>
        <input className="mk-input" value={text} placeholder="Search countries" aria-label="Add a country" onChange={(e) => setText(e.target.value)} />
        {matches.length > 0 && (
          <ul className="mkfo-suggest">
            {matches.map((c) => (
              <li key={c.code}>
                <button
                  type="button"
                  onClick={() => {
                    onChange([...codes, c.code]);
                    setText("");
                  }}
                >
                  {c.name} <span className="mk-muted">{c.code}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function RulesTab({ form, set }) {
  const r = form.rules || {};
  const pages = r.pages || { mode: "all", paths: [] };
  const t = r.trigger || {};
  const a = r.audience || {};
  const f = r.frequency || {};
  const placed = form.type === "footer" || form.type === "section";
  const devices = Array.isArray(a.devices) ? a.devices : DEVICES;
  const utmBad = a.utm && !parseUtmRule(a.utm);
  const announcement = form.kind === "announcement";

  return (
    <div className="mk-stack">
      <p className="mkfo-summary">{describeRules(form)}</p>
      {placed ? (
        <Notice tone="info" title={form.type === "footer" ? "Footer forms are placed in the footer" : "Page-section forms are placed with the page builder"}>
          {form.type === "footer"
            ? "Pick this form in Settings › General › Footer, in the Newsletter column (“Use form”). It shows on every page that has the footer."
            : "Add a “Sign-up form” section to any page in Pages › Edit with builder, and choose this form in it."}
        </Notice>
      ) : (
        <>
          <Card title="Where">
            <div className="mkfo-radio-list">
              <Radio name="pf-pages" checked={pages.mode === "all"} onChange={() => set("rules.pages.mode", "all")}>Every page</Radio>
              <Radio name="pf-pages" checked={pages.mode === "include"} onChange={() => set("rules.pages.mode", "include")}>Only these pages</Radio>
              <Radio name="pf-pages" checked={pages.mode === "exclude"} onChange={() => set("rules.pages.mode", "exclude")}>Every page except these</Radio>
            </div>
            {pages.mode !== "all" && (
              <div style={{ marginTop: 12 }}>
                <PagePicker paths={pages.paths || []} onChange={(p) => set("rules.pages.paths", p)} />
              </div>
            )}
            <p className="mk-field-hint">Checkout, account (profile), affiliate and admin pages never show sign-up forms.</p>
          </Card>

          <Card title="When it opens">
            <div className="mkfo-radio-list">
              {TRIGGERS.map((tr) => (
                <Radio key={tr.id} name="pf-trigger" checked={(t.type || "delay") === tr.id} onChange={() => set("rules.trigger.type", tr.id)}>
                  {tr.id === "delay" ? (
                    <>After <Num label="Seconds" value={t.delaySeconds} max={600} onChange={(x) => set("rules.trigger.delaySeconds", x)} /> seconds</>
                  ) : tr.id === "scroll" ? (
                    <>After scrolling <Num label="Percent" value={t.scrollPercent} min={1} max={100} onChange={(x) => set("rules.trigger.scrollPercent", x)} />% of the page</>
                  ) : tr.id === "pageviews" ? (
                    <>After viewing <Num label="Pages" value={t.pageViews} min={1} max={50} onChange={(x) => set("rules.trigger.pageViews", x)} /> pages</>
                  ) : tr.id === "click" ? (
                    <>Only when a link to <code className="mk-code">#join</code> is clicked</>
                  ) : (
                    tr.label
                  )}
                </Radio>
              ))}
            </div>
            {t.type === "click" && (
              <p className="mk-field-hint">Add a link whose address ends in #join (for example a menu item or button linking to “/#join”). Only popups and slide-ins can open this way.</p>
            )}
          </Card>

          <Card title="Who">
            <div className="mk-stack">
              <div className="mkfo-radio-list">
                <Radio name="pf-visitors" checked={(a.visitors || "all") === "all"} onChange={() => set("rules.audience.visitors", "all")}>Everyone</Radio>
                <Radio name="pf-visitors" checked={a.visitors === "new"} onChange={() => set("rules.audience.visitors", "new")}>New visitors (first visit)</Radio>
                <Radio name="pf-visitors" checked={a.visitors === "returning"} onChange={() => set("rules.audience.visitors", "returning")}>Returning visitors</Radio>
              </div>
              {!announcement && (
                <div className="mkfo-radio-list">
                  <label className="mkfo-check">
                    <input type="checkbox" checked={Boolean(a.hideSubscribed)} onChange={(e) => set("rules.audience.hideSubscribed", e.target.checked)} />
                    Hide from people who already subscribed (in this browser)
                  </label>
                  <label className="mkfo-check">
                    <input type="checkbox" checked={Boolean(a.hideOptedInCustomers)} onChange={(e) => set("rules.audience.hideOptedInCustomers", e.target.checked)} />
                    Hide from signed-in customers who opted in to emails
                  </label>
                </div>
              )}
              <div className="mk-field">
                <span className="mk-label">Devices</span>
                <div className="mkfo-checks">
                  {DEVICES.map((d) => (
                    <label key={d} className="mkfo-check">
                      <input
                        type="checkbox"
                        checked={devices.includes(d)}
                        onChange={(e) => set("rules.audience.devices", e.target.checked ? DEVICES.filter((x) => x === d || devices.includes(x)) : devices.filter((x) => x !== d))}
                      />
                      {d[0].toUpperCase() + d.slice(1)}
                    </label>
                  ))}
                </div>
                {devices.length === 0 && <p className="mk-field-error">Tick at least one device, or nobody sees it.</p>}
              </div>
              <Field label="Only visitors arriving with (optional)" hint="For example utm_source=instagram. Matches the visit's landing link." error={utmBad ? "Write it as utm_source=value." : undefined}>
                <input className="mk-input" value={a.utm || ""} placeholder="utm_source=instagram" onChange={(e) => set("rules.audience.utm", e.target.value)} />
              </Field>
              <div className="mk-field">
                <label className="mk-label" htmlFor="pf-country-mode">Countries</label>
                <ThemedSelect id="pf-country-mode" className="mk-select mk-select--auto" value={a.countryMode || "all"} onChange={(e) => set("rules.audience.countryMode", e.target.value)}>
                  <option value="all">Every country</option>
                  <option value="include">Only these countries</option>
                  <option value="exclude">Every country except these</option>
                </ThemedSelect>
                {a.countryMode && a.countryMode !== "all" && (
                  <div style={{ marginTop: 8 }}>
                    <CountryPicker codes={a.countries || []} onChange={(c) => set("rules.audience.countries", c)} />
                  </div>
                )}
                <p className="mk-field-hint">Uses the visitor country from the CDN (the same one visitor analytics uses). If it cannot be told, “only these countries” forms stay hidden.</p>
              </div>
            </div>
          </Card>

          <Card title="How often">
            <div className="mk-stack">
              <div className="mkfo-radio-list">
                {FREQUENCIES.map((fr) => (
                  <Radio key={fr.id} name="pf-freq" checked={(f.mode || "session") === fr.id} onChange={() => set("rules.frequency.mode", fr.id)}>
                    {fr.id === "days" ? (
                      <>Once every <Num label="Days" value={f.everyDays} min={1} max={365} onChange={(x) => set("rules.frequency.everyDays", x)} /> days</>
                    ) : (
                      fr.label
                    )}
                  </Radio>
                ))}
              </div>
              <div className="mkfo-inline">
                After it is closed, wait <Num label="Days after closing" value={f.afterCloseDays} max={365} onChange={(x) => set("rules.frequency.afterCloseDays", x)} /> days before showing it again
              </div>
              <div className="mkfo-grid2">
                <div className="mk-field">
                  <label className="mk-label" htmlFor="pf-start">Run from</label>
                  <DatePicker id="pf-start" aria-label="Run from" className="mk-input" value={toDay(r.startAt)} max={toDay(r.endAt) || undefined} onChange={(e) => set("rules.startAt", fromDay(e.target.value, false))} placeholder="Straight away" />
                </div>
                <div className="mk-field">
                  <label className="mk-label" htmlFor="pf-end">Run until</label>
                  <DatePicker id="pf-end" aria-label="Run until" className="mk-input" value={toDay(r.endAt)} min={toDay(r.startAt) || undefined} onChange={(e) => set("rules.endAt", fromDay(e.target.value, true))} placeholder="No end date" />
                </div>
              </div>
              <Field label="Priority" hint="Only one popup or slide-in shows per page (and one top bar): when several could, the highest number wins. On a tie, the most recently saved form wins.">
                <Num label="Priority" value={r.priority} max={1000} onChange={(x) => set("rules.priority", x)} />
              </Field>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
