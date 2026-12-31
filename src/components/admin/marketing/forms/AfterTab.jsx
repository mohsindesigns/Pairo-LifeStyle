"use client";

// After sign-up tab: reward, what shows on screen, lists and tags, and emails (double opt-in,
// automation, team notification).

import { useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { Card, Field, Notice } from "@/components/admin/marketing/ui";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { normalizeTags } from "@/lib/signupForms/defaults";
import { useMoney } from "@/lib/useStoreCurrency";

function Radio({ name, checked, onChange, children }) {
  return (
    <label className="mkfo-check">
      <input type="radio" name={name} checked={checked} onChange={onChange} />
      <span className="mkfo-inline">{children}</span>
    </label>
  );
}

function TagsInput({ tags, onChange }) {
  const [text, setText] = useState("");
  const add = () => {
    const next = normalizeTags([...tags, ...text.split(",")]);
    onChange(next);
    setText("");
  };
  return (
    <div className="mk-stack" style={{ gap: 8 }}>
      {tags.length > 0 && (
        <div className="mkfo-chips">
          {tags.map((t) => (
            <span key={t} className="mkfo-chip">
              {t}
              <button type="button" aria-label={`Remove tag ${t}`} onClick={() => onChange(tags.filter((x) => x !== t))}>
                <X aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}
      <input
        className="mk-input"
        value={text}
        placeholder="Type a tag and press Enter, e.g. popup-10"
        aria-label="Add a tag"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            if (text.trim()) add();
          }
        }}
        onBlur={() => text.trim() && add()}
      />
    </div>
  );
}

export default function AfterTab({ form, set, options }) {
  const { symbol } = useMoney();
  const a = form.afterSignup || {};
  const reward = a.reward || {};
  const personal = reward.personal || {};
  const success = a.success || {};
  const lists = a.lists || [];
  const announcement = form.kind === "announcement";
  const automations = options?.automations || [];
  const chosenFlow = automations.find((x) => x._id === a.automationId);

  if (announcement) {
    return (
      <Notice tone="info" title="Announcements have no sign-up">
        This form shows an image and a button link, with no email field, so there is nothing to do after a sign-up. Switch it to a sign-up form on the
        Content tab to use rewards, lists and emails.
      </Notice>
    );
  }

  return (
    <div className="mk-stack">
      <Card title="Reward">
        <div className="mkfo-radio-list">
          <Radio name="pf-reward" checked={(reward.mode || "none") === "none"} onChange={() => set("afterSignup.reward.mode", "none")}>No reward</Radio>
          <Radio name="pf-reward" checked={reward.mode === "coupon"} onChange={() => set("afterSignup.reward.mode", "coupon")}>Show an existing coupon</Radio>
          {reward.mode === "coupon" && (
            <div style={{ marginLeft: 24 }}>
              <ThemedSelect aria-label="Coupon" className="mk-select mk-select--auto" value={reward.couponId || ""} onChange={(e) => set("afterSignup.reward.couponId", e.target.value)}>
                <option value="">Choose a coupon…</option>
                {(options?.coupons || []).map((c) => (
                  <option key={c._id} value={c._id}>{c.label}</option>
                ))}
              </ThemedSelect>
              <p className="mk-field-hint">From <Link href="/admin/discounts">Discount coupons</Link>. Everyone sees the same code; an expired or used-up coupon shows no code.</p>
            </div>
          )}
          <Radio name="pf-reward" checked={reward.mode === "personal"} onChange={() => set("afterSignup.reward.mode", "personal")}>A personal one-time code for each subscriber</Radio>
          {reward.mode === "personal" && (
            <div style={{ marginLeft: 24 }} className="mk-stack">
              <div className="mkfo-inline">
                <input
                  type="number"
                  className="mk-input mk-input--sm mkfo-num"
                  aria-label="Amount"
                  min={0}
                  value={personal.amount ?? ""}
                  onChange={(e) => set("afterSignup.reward.personal.amount", e.target.value === "" ? "" : Number(e.target.value))}
                />
                <span className="mk-seg" role="group" aria-label="Discount type">
                  {[["percent", "% off"], ["fixed", `${symbol.trim()} off`]].map(([id, t]) => (
                    <button key={id} type="button" className="mk-seg-btn" aria-pressed={(personal.type || "percent") === id} onClick={() => set("afterSignup.reward.personal.type", id)}>
                      {t}
                    </button>
                  ))}
                </span>
              </div>
              <div className="mkfo-inline">
                Expires after
                <input type="number" className="mk-input mk-input--sm mkfo-num" aria-label="Days until it expires" min={1} max={365} value={personal.expiresDays ?? ""} onChange={(e) => set("afterSignup.reward.personal.expiresDays", e.target.value === "" ? "" : Number(e.target.value))} />
                days
              </div>
              <div className="mkfo-inline">
                Minimum order
                <input type="number" className="mk-input mk-input--sm mkfo-num" aria-label="Minimum order" min={0} value={personal.minOrder ?? ""} onChange={(e) => set("afterSignup.reward.personal.minOrder", e.target.value === "" ? "" : Number(e.target.value))} />
                (0 = none)
              </div>
              <p className="mk-field-hint" style={{ margin: 0 }}>
                Made the way abandoned-cart reminders make theirs: works once, only for that email, named after them (e.g. SARAH10). Signing up again through this form shows the same code.
              </p>
            </div>
          )}
        </div>
      </Card>

      <Card title="On screen">
        <div className="mk-stack">
          <div className="mkfo-radio-list">
            <Radio name="pf-success" checked={(success.mode || "message") === "message"} onChange={() => set("afterSignup.success.mode", "message")}>Show a thank-you message</Radio>
            <Radio name="pf-success" checked={success.mode === "redirect"} onChange={() => set("afterSignup.success.mode", "redirect")}>Send them to a page</Radio>
          </div>
          {success.mode === "redirect" ? (
            <Field label="Page" hint="A page on this site, e.g. /welcome. The code (if any) is added as ?code=…">
              <input className="mk-input" value={success.redirectUrl || ""} placeholder="/welcome" onChange={(e) => set("afterSignup.success.redirectUrl", e.target.value)} />
            </Field>
          ) : (
            <>
              <Field label="Thank-you title" hint="Their first name is added after it when they gave one.">
                <input className="mk-input" maxLength={200} value={success.title || ""} onChange={(e) => set("afterSignup.success.title", e.target.value)} />
              </Field>
              <Field label="Thank-you text">
                <textarea className="mk-textarea" rows={3} maxLength={1000} value={success.text || ""} onChange={(e) => set("afterSignup.success.text", e.target.value)} />
              </Field>
            </>
          )}
          {["popup", "slidein", "topbar"].includes(form.type) && (
            <div className="mkfo-inline">
              Close it automatically after
              <input type="number" className="mk-input mk-input--sm mkfo-num" aria-label="Seconds" min={0} max={120} value={success.autoCloseSeconds ?? 0} onChange={(e) => set("afterSignup.success.autoCloseSeconds", e.target.value === "" ? "" : Number(e.target.value))} />
              seconds (0 = they close it)
            </div>
          )}
        </div>
      </Card>

      <Card title="Lists and tags">
        <div className="mk-stack">
          <div className="mk-field">
            <span className="mk-label">Add to lists</span>
            {(options?.lists || []).length === 0 ? (
              <p className="mk-field-hint" style={{ margin: 0 }}>
                No lists yet. <Link href="/admin/marketing/lists">Create one in Lists</Link>.
              </p>
            ) : (
              <div className="mkfo-checks">
                {options.lists.map((l) => (
                  <label key={l._id} className="mkfo-check">
                    <input type="checkbox" checked={lists.includes(l._id)} onChange={(e) => set("afterSignup.lists", e.target.checked ? [...lists, l._id] : lists.filter((x) => x !== l._id))} />
                    {l.name}
                  </label>
                ))}
              </div>
            )}
          </div>
          <div className="mk-field">
            <span className="mk-label">Tags</span>
            <TagsInput tags={a.tags || []} onChange={(t) => set("afterSignup.tags", t)} />
          </div>
          <Field label="Source name" hint={`Shown as the contact's source: “Newsletter form (${String(a.sourceName || "").trim() || form.name || "form name"})”. Leave empty to use the form name.`}>
            <input className="mk-input" maxLength={100} value={a.sourceName || ""} placeholder={form.name} onChange={(e) => set("afterSignup.sourceName", e.target.value)} />
          </Field>
        </div>
      </Card>

      <Card title="Emails">
        <div className="mk-stack">
          <label className="mkfo-check">
            <input type="checkbox" checked={Boolean(a.doubleOptIn)} onChange={(e) => set("afterSignup.doubleOptIn", e.target.checked)} />
            Double opt-in: send a confirm email and subscribe them only after they click the link
          </label>
          {a.doubleOptIn && (
            <p className="mk-field-hint" style={{ margin: "-8px 0 0 22px" }}>
              The form then says “check your inbox”. Lists, tags, automation and the reward code happen when they confirm; the link works for 7 days. It needs email sending
              (SMTP) set up, see Marketing › Settings: without it, visitors get an error message instead of the confirm email.
            </p>
          )}
          <div className="mk-field">
            <label className="mk-label" htmlFor="pf-flow">Start automation</label>
            <ThemedSelect id="pf-flow" className="mk-select mk-select--auto" value={a.automationId || ""} onChange={(e) => set("afterSignup.automationId", e.target.value)}>
              <option value="">None (only the flows triggered by new subscribers)</option>
              {automations.map((x) => (
                <option key={x._id} value={x._id}>
                  {x.name}
                  {x.status !== "active" ? ` (${x.status})` : ""}
                </option>
              ))}
            </ThemedSelect>
            <p className="mk-field-hint">
              Your welcome automation keeps starting by itself for every new subscriber; pick a flow here only for one that is not triggered that way.
              {chosenFlow && chosenFlow.status !== "active" ? " This flow is not active, so nobody is enrolled until you activate it." : ""}
            </p>
          </div>
          <Field label="Notify team" hint="Email this address on every sign-up through this form. Leave empty for none.">
            <input className="mk-input" type="email" value={a.notifyEmail || ""} placeholder="team@example.com" onChange={(e) => set("afterSignup.notifyEmail", e.target.value)} />
          </Field>
          <p className="mk-field-hint" style={{ margin: 0 }}>Someone who unsubscribed and signs up again through this form is subscribed again.</p>
        </div>
      </Card>
    </div>
  );
}
