"use client";

// Add / edit one reminder email (Orders › Abandoned Carts › Reminder emails). Layout: WordPress edit
// screen with "When to send", "Discount" and "Email content" boxes, and Publish, Performance,
// templates and merge tags beside them. The HTML is never run in this page: Preview shows it in a
// sandboxed iframe without scripts.
import { useEffect, useMemo, useRef, useState } from "react";
import Select from "@/components/ui/Select";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import RequirePermission from "@/components/admin/RequirePermission";
import { WP } from "@/components/admin/wp";
import { Notice } from "@/components/admin/wp-list";
import { Switch } from "@/components/admin/cart-reminders/parts";
import CodeEditor from "@/components/admin/cart-reminders/CodeEditor";
import { usePopup } from "@/context/PopupContext";
import { can } from "@/lib/rbac";
import { MERGE_TAGS, STARTERS, blankReminder, hasUnsubscribeTag, personalOfferLabel } from "@/lib/cartReminders/content";
import { useMoney } from "@/lib/useStoreCurrency";
import { formatPriceFixed } from "@/lib/money";

const EmailBuilder = dynamic(() => import("@/components/admin/marketing/builder/EmailBuilder"), {
  ssr: false,
  loading: () => <p className="m-0 p-3 text-[#646970]">Loading the visual builder…</p>,
});

export default function EditReminderPage() {
  return (
    <RequirePermission permission="orders.view">
      <Editor />
    </RequirePermission>
  );
}

const ctl = "h-[30px] px-2 rounded-[4px] border border-[#8c8f94] bg-white text-[14px] text-[#2c3338] focus:border-[#2271b1] focus:ring-1 focus:ring-[#2271b1] focus:outline-none disabled:bg-[#f6f7f7] disabled:border-[#dcdcde] disabled:text-[#a7aaad]";
const box = "bg-white border border-[#c3c4c7]";
const boxHead = "m-0 px-3 py-2 border-b border-[#c3c4c7] text-[14px] font-semibold text-[#1d2327]";
const desc = "mt-1 mb-0 text-[13px] text-[#646970]";

function Row({ label, htmlFor, children, last = false, narrow = false }) {
  return (
    <div className={`grid grid-cols-1 ${narrow ? "md:grid-cols-[186px_1fr] py-1.5" : "md:grid-cols-[200px_1fr] py-2.5"} gap-x-2.5 gap-y-1 ${last ? "" : "border-b border-[#f0f0f1]"}`}>
      {htmlFor ? (
        <label htmlFor={htmlFor} className={`font-semibold text-[#1d2327] ${narrow ? "text-[13px] md:pt-1.5" : "text-[14px] md:pt-[5px]"}`}>{label}</label>
      ) : (
        <span className={`font-semibold text-[#1d2327] ${narrow ? "text-[13px] md:pt-0.5" : "text-[14px] md:pt-[5px]"}`}>{label}</span>
      )}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function MoneyInput({ id, value, onChange, placeholder = "", disabled }) {
  const { symbol } = useMoney();
  return (
    <span className="inline-flex items-center border border-[#8c8f94] rounded-[4px] h-[30px] bg-white overflow-hidden focus-within:border-[#2271b1] focus-within:ring-1 focus-within:ring-[#2271b1]">
      <span className="px-1.5 text-[#646970] bg-[#f6f7f7] border-r border-[#dcdcde] h-full leading-[28px]">{symbol.trim()}</span>
      <input id={id} type="number" min="0" step="0.01" inputMode="decimal" value={value} onChange={onChange} placeholder={placeholder} disabled={disabled} className="border-0 w-[84px] px-2 text-[14px] outline-none h-full" />
    </span>
  );
}

function Checklist({ items, selected, onChange, empty }) {
  const [q, setQ] = useState("");
  const list = items.filter((i) => !q || i.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="mt-2 max-w-[420px]">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" aria-label="Search" className={`${ctl} w-full text-[13px]`} />
      <div className="mt-1 max-h-[180px] overflow-y-auto border border-[#dcdcde] bg-white p-2 flex flex-col gap-1">
        {list.length === 0 ? <span className="text-[#646970]">{empty}</span> : list.map((i) => (
          <label key={i._id} className="flex items-start gap-1.5 cursor-pointer">
            <input type="checkbox" className="mt-[3px]" checked={selected.includes(i._id)} onChange={() => onChange(selected.includes(i._id) ? selected.filter((x) => x !== i._id) : [...selected, i._id])} />
            <span className="break-words">{i.name}</span>
          </label>
        ))}
      </div>
      <p className={desc}>{selected.length} selected.</p>
    </div>
  );
}

const NO_BLOCKS = [];
const NO_DESIGN = {};
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");

function Editor() {
  const { id } = useParams();
  const isNew = id === "new";
  const router = useRouter();
  const search = useSearchParams();
  const { data: session } = useSession();
  const canEdit = can(session?.user, "orders.update");
  const { showConfirm } = usePopup();
  // Money in the store currency: "$10.00" / "Rs 2,800".
  const { currency, symbol } = useMoney();
  const money = (n) => formatPriceFixed(n, currency);
  const [form, setForm] = useState(() => (isNew ? blankReminder() : null));
  const [meta, setMeta] = useState({ updatedAt: null, updatedByName: "" });
  const [stats, setStats] = useState({ sent: 0, opened: 0, clicked: 0, orders: 0, revenue: 0 });
  const [idleMinutes, setIdleMinutes] = useState(60);
  const [options, setOptions] = useState({ products: [], categories: [], coupons: [], sampleTags: null });
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(search.get("saved") === "1" ? "Email saved." : "");
  const [error, setError] = useState("");
  const [testToInput, setTestTo] = useState(null);
  const testTo = testToInput ?? session?.user?.email ?? "";
  const [testing, setTesting] = useState(false);
  const [preview, setPreview] = useState(null); // { html, subject } while open
  const [copied, setCopied] = useState("");
  const codeRef = useRef(null);
  const testRef = useRef(null);

  useEffect(() => {
    fetch("/api/admin/abandoned-carts/reminders/options", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => j && !j.error && setOptions(j))
      .catch(() => {});
    if (isNew) {
      fetch("/api/admin/abandoned-carts/reminders/settings", { cache: "no-store" })
        .then((r) => r.json())
        .then((j) => j?.settings && setIdleMinutes(j.settings.idleMinutes))
        .catch(() => {});
      return;
    }
    (async () => {
      try {
        const res = await fetch(`/api/admin/abandoned-carts/reminders/${id}`, { cache: "no-store" });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error || "Could not load the email.");
        const r = j.reminder;
        setForm({
          ...blankReminder(),
          ...r,
          cartTotal: { op: r.cartTotal?.op || "at_least", amount: r.cartTotal?.amount ?? "" },
          products: { mode: r.products?.mode || "any", productIds: (r.products?.productIds || []).map(String), categoryIds: (r.products?.categoryIds || []).map(String) },
          discount: { mode: r.discount?.mode || "none", personal: { ...blankReminder().discount.personal, ...(r.discount?.personal || {}) }, couponId: r.discount?.couponId ? String(r.discount.couponId) : "" },
        });
        setMeta({ updatedAt: r.updatedAt, updatedByName: r.updatedByName || "" });
        setStats(j.stats);
        setIdleMinutes(j.idleMinutes);
      } catch (e) {
        setError(e.message);
      }
    })();
  }, [id, isNew]);

  useEffect(() => {
    if (form && search.get("test") === "1" && testRef.current) {
      testRef.current.scrollIntoView({ block: "center" });
      testRef.current.focus();
    }
  }, [form, search]);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setIn = (key, patch) => setForm((f) => ({ ...f, [key]: { ...f[key], ...patch } }));
  const setPersonal = (patch) => setForm((f) => ({ ...f, discount: { ...f.discount, personal: { ...f.discount.personal, ...patch } } }));

  const payload = () => ({
    ...form,
    cartTotal: { op: form.cartTotal.op, amount: form.cartTotal.amount === "" ? null : form.cartTotal.amount },
    discount: { ...form.discount, couponId: form.discount.couponId || null },
  });

  // Builder preview values for the cart tags, with this email's own discount wording.
  const builderValue = useMemo(() => ({ blocks: form?.blocks || NO_BLOCKS, design: form?.design || NO_DESIGN }), [form?.blocks, form?.design]);

  const sampleMerge = useMemo(() => {
    if (!options.sampleTags || !form) return undefined;
    const p = form.discount?.personal || {};
    const coupon = options.coupons.find((c) => c._id === form.discount?.couponId);
    const label = form.discount?.mode === "personal" ? (p.type === "fixed" ? `${formatPriceFixed(p.amount, currency)} off` : personalOfferLabel(p)) : form.discount?.mode === "coupon" && coupon ? (coupon.type === "percentage" ? `${coupon.value}% off` : `${formatPriceFixed(coupon.value, currency)} off`) : "";
    return {
      ...options.sampleTags,
      discount_label: label,
      discount_code: form.discount?.mode === "coupon" ? coupon?.code || "" : form.discount?.mode === "personal" ? (form.discount?.personal?.type === "fixed" ? `SARAH${Math.round(Number(form.discount?.personal?.amount) || 0)}OFF` : `SARAH${Math.round(Number(form.discount?.personal?.amount) || 0)}`) : "",
      discount_expires: form.discount?.mode === "personal" ? `in ${Number(p.expiresHours) || 0} hours` : "",
    };
  }, [options, form, currency]);

  const save = async (e) => {
    e?.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(isNew ? "/api/admin/abandoned-carts/reminders" : `/api/admin/abandoned-carts/reminders/${id}`, {
        method: isNew ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload()),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Could not save the email.");
      if (isNew) {
        router.replace(`/admin/abandoned-carts/emails/${j.reminder._id}?saved=1`);
        return;
      }
      setMeta({ updatedAt: j.reminder.updatedAt, updatedByName: j.reminder.updatedByName || "" });
      setNotice("Email saved.");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const remove = async () => {
    if (!(await showConfirm(`Delete “${form.name}”? Carts that would have received it move on to the next active email. This cannot be undone.`))) return;
    const res = await fetch(`/api/admin/abandoned-carts/reminders/${id}`, { method: "DELETE" });
    if (res.ok) router.push("/admin/abandoned-carts/emails");
    else setError((await res.json().catch(() => ({}))).error || "Could not delete the email.");
  };

  const openPreview = async () => {
    setError("");
    try {
      const res = await fetch("/api/admin/abandoned-carts/reminders/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload(), name: form.name || "Preview" }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Could not build the preview.");
      setPreview(j);
    } catch (e) {
      setError(e.message);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const sendTest = async () => {
    setTesting(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/abandoned-carts/reminders/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: testTo, email: { ...payload(), name: form.name || "Test" } }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "The test was not sent.");
      if (j.status !== "sent") throw new Error(j.error || `The test was not sent (${j.skipReason || j.status}).`);
      setNotice(j.sandbox ? `Test recorded for ${testTo}, but not delivered: the mail server (SMTP) is not configured.` : `Test email sent to ${testTo}.`);
    } catch (e) {
      setError(e.message);
    } finally {
      setTesting(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const applyStarter = async (s) => {
    if (!(await showConfirm(`Replace the current content with “${s.name}”?`, "Start from a template"))) return;
    setForm((f) => ({
      ...f,
      ...(f.contentMode === "html" ? { html: s.html } : { blocks: s.blocks.map((b) => ({ ...b, props: { ...b.props } })), design: {} }),
      subject: s.subject,
      preheader: s.preheader,
    }));
  };

  const insertTag = async (tag) => {
    if (form.contentMode === "html" && codeRef.current) {
      codeRef.current.insert(tag);
      return;
    }
    try {
      await navigator.clipboard.writeText(tag);
      setCopied(tag);
      setTimeout(() => setCopied(""), 2500);
    } catch {
      setCopied("");
    }
  };

  if (!form) {
    return (
      <div className="wp-wrap min-w-0 max-w-full text-[#3c434a]">
        <h1 className="wp-heading-inline">Edit Reminder Email</h1>
        {error ? <Notice type="error">{error}</Notice> : <p className={WP.muted}>Loading…</p>}
      </div>
    );
  }

  const d = form.discount;
  const html = form.contentMode === "html";
  const missingUnsub = html && !hasUnsubscribeTag(form.html);
  const openRate = stats.sent ? Math.round((stats.opened / stats.sent) * 100) : 0;

  return (
    <div className="wp-wrap min-w-0 max-w-full overflow-x-clip text-[#3c434a]">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h1 className="wp-heading-inline">{isNew ? "Add New Reminder Email" : "Edit Reminder Email"}</h1>
        <Link href="/admin/abandoned-carts/emails" className="text-[13px] text-[#2271b1] hover:text-[#135e96]">← All reminder emails</Link>
      </div>
      <hr className="wp-header-end" />
      {notice && <Notice type="success" onDismiss={() => setNotice("")}>{notice}</Notice>}
      {error && <Notice type="error" onDismiss={() => setError("")}>{error}</Notice>}

      <form onSubmit={save} className="mt-2.5">
        <fieldset disabled={!canEdit} className="m-0 p-0 border-0 min-w-0">
          <input
            value={form.name}
            onChange={(e) => set({ name: e.target.value })}
            aria-label="Email name"
            placeholder="Email name"
            required
            className="block w-full h-10 border border-[#8c8f94] rounded-[4px] px-2.5 text-[20px] text-[#1d2327] bg-white focus:border-[#2271b1] focus:ring-1 focus:ring-[#2271b1] focus:outline-none"
          />

          <div className="mt-2.5 flex flex-col min-[851px]:flex-row gap-5 items-start">
            <div className="flex-1 min-w-0 w-full flex flex-col gap-5">
              {/* When to send */}
              <section className={box}>
                <h2 className={boxHead}>When to send</h2>
                <div className="px-3 pb-1">
                  <Row label="Send this email" htmlFor="re-delay">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input id="re-delay" type="number" min="0" inputMode="numeric" required value={form.delay.value} onChange={(e) => setIn("delay", { value: e.target.value })} className={`${ctl} w-[60px]`} />
                      <Select aria-label="Unit" value={form.delay.unit} onChange={(e) => setIn("delay", { unit: e.target.value })} className={ctl}>
                        <option value="hours">hours</option>
                        <option value="minutes">minutes</option>
                        <option value="days">days</option>
                      </Select>
                      <span className="text-[14px]">after the cart is left</span>
                    </div>
                    <p className={desc}>
                      A cart counts as left after {idleMinutes} minutes with no activity (change in <Link href="/admin/abandoned-carts/settings" className="text-[#2271b1]">Settings</Link>). Emails go out in order; if an earlier email is inactive it is skipped.
                    </p>
                  </Row>
                  <Row label="Only send if the cart total is" htmlFor="re-min">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Select aria-label="Comparison" value={form.cartTotal.op} onChange={(e) => setIn("cartTotal", { op: e.target.value })} className={ctl}>
                        <option value="at_least">at least</option>
                        <option value="at_most">at most</option>
                      </Select>
                      <MoneyInput id="re-min" value={form.cartTotal.amount ?? ""} onChange={(e) => setIn("cartTotal", { amount: e.target.value })} />
                    </div>
                    <p className={desc}>Leave empty to send for every cart.</p>
                  </Row>
                  <Row label="Products in cart" htmlFor="re-prod" last>
                    <Select id="re-prod" value={form.products.mode} onChange={(e) => setIn("products", { mode: e.target.value })} className={`${ctl} w-full max-w-[320px]`}>
                      <option value="any">Any product</option>
                      <option value="products">Contains any of these products</option>
                      <option value="categories">Contains any of these categories</option>
                    </Select>
                    {form.products.mode === "any" && <p className={desc}>Or choose: contains any of these products / categories.</p>}
                    {form.products.mode === "products" && (
                      <Checklist items={options.products} selected={form.products.productIds} onChange={(v) => setIn("products", { productIds: v })} empty="No products found." />
                    )}
                    {form.products.mode === "categories" && (
                      <Checklist items={options.categories} selected={form.products.categoryIds} onChange={(v) => setIn("products", { categoryIds: v })} empty="No categories found." />
                    )}
                  </Row>
                </div>
              </section>

              {/* Discount */}
              <section className={box}>
                <h2 className={boxHead}>Discount</h2>
                <div className="p-3 flex flex-col gap-2.5 text-[14px]">
                  <label className={`flex gap-1.5 items-center cursor-pointer ${d.mode === "none" ? "font-semibold text-[#1d2327]" : ""}`}>
                    <input type="radio" name="re-d" checked={d.mode === "none"} onChange={() => setIn("discount", { mode: "none" })} /> No discount
                  </label>
                  <label className={`flex gap-1.5 items-start cursor-pointer ${d.mode === "personal" ? "font-semibold text-[#1d2327]" : ""}`}>
                    <input type="radio" name="re-d" className="mt-[3px]" checked={d.mode === "personal"} onChange={() => setIn("discount", { mode: "personal" })} /> Create a personal one-time code for each shopper
                  </label>
                  {d.mode === "personal" && (
                    <div className="ml-6 border-l-4 border-[#dcdcde] pl-3.5 text-[13px]">
                      <Row narrow label="Discount" htmlFor="re-amt">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input id="re-amt" type="number" min="0" step="0.01" inputMode="decimal" value={d.personal.amount} onChange={(e) => setPersonal({ amount: e.target.value })} className={`${ctl} w-[60px]`} />
                          <Select aria-label="Discount type" value={d.personal.type} onChange={(e) => setPersonal({ type: e.target.value })} className={ctl}>
                            <option value="percent">% off</option>
                            <option value="fixed">{symbol.trim()} off</option>
                          </Select>
                        </div>
                      </Row>
                      <Row narrow label="Code expires" htmlFor="re-exp">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input id="re-exp" type="number" min="1" inputMode="numeric" value={d.personal.expiresHours} onChange={(e) => setPersonal({ expiresHours: e.target.value })} className={`${ctl} w-[60px]`} />
                          <span className="text-[14px]">hours after the email is sent</span>
                        </div>
                      </Row>
                      <Row narrow label="Minimum order" htmlFor="re-mo">
                        <MoneyInput id="re-mo" value={d.personal.minOrder} onChange={(e) => setPersonal({ minOrder: e.target.value })} />
                      </Row>
                      <Row narrow label="Code looks like">
                        <code className="font-mono text-[14px] bg-[#f0f0f1] px-1.5 py-0.5 text-[#1d2327]">SARAH{Math.round(Number(d.personal.amount) || 0)}{d.personal.type === "fixed" ? "OFF" : ""}</code>
                        <p className={desc}>Made from the shopper&rsquo;s first name and the offer. It works for this shopper&rsquo;s email only and once.</p>
                      </Row>
                      <label className="flex gap-1.5 items-start pt-2.5 pb-0.5 cursor-pointer">
                        <input type="checkbox" className="mt-[2px]" checked={Boolean(d.personal.reuseEarlier)} onChange={(e) => setPersonal({ reuseEarlier: e.target.checked })} />
                        Reuse the code from an earlier reminder for the same cart
                      </label>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 items-center">
                    <label className={`flex gap-1.5 items-center cursor-pointer ${d.mode === "coupon" ? "font-semibold text-[#1d2327]" : ""}`}>
                      <input type="radio" name="re-d" checked={d.mode === "coupon"} onChange={() => setIn("discount", { mode: "coupon" })} /> Use an existing coupon
                    </label>
                    <Select aria-label="Coupon" disabled={d.mode !== "coupon"} value={d.couponId || ""} onChange={(e) => setIn("discount", { couponId: e.target.value })} className={`${ctl} w-full max-w-[220px]`}>
                      <option value="">Choose a coupon…</option>
                      {options.coupons.map((c) => (
                        <option key={c._id} value={c._id}>{c.code}</option>
                      ))}
                    </Select>
                  </div>
                </div>
              </section>

              {/* Email content */}
              <section className={box}>
                <h2 className={boxHead}>Email content</h2>
                <div className="px-3">
                  <Row label="Subject" htmlFor="re-subj">
                    <input id="re-subj" required value={form.subject} onChange={(e) => set({ subject: e.target.value })} className={`${ctl} w-full`} />
                  </Row>
                  <Row label="Preheader" htmlFor="re-pre" last>
                    <input id="re-pre" value={form.preheader} onChange={(e) => set({ preheader: e.target.value })} title="The short line most inboxes show next to the subject" className={`${ctl} w-full`} />
                  </Row>
                </div>
                <div className="px-3 pb-3">
                  <div className="flex justify-end gap-1" role="tablist" aria-label="Content editor">
                    {[["visual", "Visual builder"], ["html", "HTML code"]].map(([k, label]) => {
                      const on = form.contentMode === k;
                      return (
                        <button
                          key={k}
                          type="button"
                          role="tab"
                          aria-selected={on}
                          onClick={() => set({ contentMode: k })}
                          className={`px-2.5 py-[5px] border border-b-0 text-[13px] cursor-pointer ${
                            on ? (k === "html" ? "bg-[#1e1e1e] border-[#1e1e1e] text-white font-semibold" : "bg-white border-[#c3c4c7] text-[#1d2327] font-semibold") : "bg-[#f6f7f7] border-[#dcdcde] text-[#646970] hover:text-[#1d2327]"
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  {html ? (
                    <div className="border-t border-[#1e1e1e]">
                      <CodeEditor ref={codeRef} value={form.html} onChange={(v) => set({ html: v })} />
                    </div>
                  ) : (
                    <div className="border border-[#c3c4c7] min-w-0">
                      <EmailBuilder
                        value={builderValue}
                        onChange={({ blocks, design }) => set({ blocks, design })}
                        subject={form.subject}
                        preheader={form.preheader}
                        sampleMerge={sampleMerge}
                        height="680px"
                      />
                    </div>
                  )}
                  {html ? (
                    <p className={`${desc} mt-2`}>
                      Your HTML is sent as written. Include <code className="font-mono bg-[#f0f0f1] px-1 text-[#1d2327]">{"{{unsubscribe_link}}"}</code>; emails without it are not sent.
                    </p>
                  ) : (
                    <p className={`${desc} mt-2`}>The footer block adds the unsubscribe link and your address to every visual email.</p>
                  )}
                  {missingUnsub && (
                    <Notice type="error">
                      This HTML has no <code className="font-mono">{"{{unsubscribe_link}}"}</code>, so this email will not be sent until you add it.
                    </Notice>
                  )}
                  <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-[#f0f0f1]">
                    <button type="button" onClick={openPreview} className={WP.btnSecondary}>Preview</button>
                    <label htmlFor="re-test" className="md:ml-3">Send test email to:</label>
                    <input id="re-test" ref={testRef} type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} aria-label="Test email address" className={`${ctl} text-[13px] w-full sm:w-[240px]`} />
                    <button type="button" onClick={sendTest} disabled={testing || !testTo} className={WP.btnSecondary}>{testing ? "Sending…" : "Send"}</button>
                    <span className="text-[#646970] md:ml-1">Uses sample cart data.</span>
                  </div>
                </div>
              </section>
            </div>

            <aside className="w-full min-[851px]:w-[280px] shrink-0 flex flex-col gap-5">
              <section className={box}>
                <h2 className={boxHead}>Publish</h2>
                <div className="p-3 flex flex-col gap-2.5">
                  <span>Status: <strong>{form.active ? "Active" : "Inactive"}</strong></span>
                  <Switch checked={form.active} onChange={(v) => set({ active: v })} label={form.active ? "Active" : "Inactive"} srLabel="Active" className="self-start" />
                  <p className="m-0 text-[#646970]">Inactive emails are never sent. Carts that would have received it move on to the next active email.</p>
                  {meta.updatedAt && <span className="text-[#646970]">Last edited {fmtDate(meta.updatedAt)}{meta.updatedByName ? ` by ${meta.updatedByName}` : ""}</span>}
                </div>
                <div className="px-3 py-2.5 bg-[#f6f7f7] border-t border-[#dcdcde] flex justify-between items-center gap-2">
                  {!isNew ? <button type="button" onClick={remove} className="bg-transparent border-0 p-0 text-[#b32d2e] hover:text-[#d63638] cursor-pointer underline">Delete</button> : <span />}
                  <button type="submit" disabled={saving} className={WP.btnPrimary}>{saving ? "Saving…" : "Save email"}</button>
                </div>
              </section>

              <section className={box}>
                <h2 className={boxHead}>Performance (30 days)</h2>
                <div className="px-3 pt-1.5 pb-2.5 flex flex-col">
                  {[
                    ["Sent", stats.sent],
                    ["Opened", <>{stats.opened} <span className="font-normal text-[#646970]">({openRate}%)</span></>],
                    ["Clicked", stats.clicked],
                    ["Orders", stats.orders],
                    ["Revenue", money(stats.revenue)],
                  ].map(([k, v], i, a) => (
                    <div key={k} className={`flex justify-between py-1.5 ${i < a.length - 1 ? "border-b border-[#f0f0f1]" : ""}`}>
                      <span>{k}</span>
                      <strong className="text-[#1d2327]">{v}</strong>
                    </div>
                  ))}
                </div>
              </section>

              <section className={box}>
                <h2 className={boxHead}>Start from a template</h2>
                <ul className="m-0 px-3 py-2.5 list-none flex flex-col gap-2.5">
                  {STARTERS.map((s) => (
                    <li key={s.key} className="flex justify-between gap-2">
                      <div>
                        <strong className="text-[#1d2327]">{s.name}</strong>
                        <div className="text-[#646970]">{s.description}</div>
                      </div>
                      <button type="button" onClick={() => applyStarter(s)} className="bg-transparent border-0 p-0 text-[#2271b1] hover:text-[#135e96] cursor-pointer self-start">Use</button>
                    </li>
                  ))}
                </ul>
                <p className="m-0 px-3 pb-3 text-[#646970]">Replaces the current content.</p>
              </section>

              <section className={box}>
                <h2 className={boxHead}>Merge tags</h2>
                <p className="m-0 px-3 pt-2 pb-1 text-[#646970]">
                  Click a tag to insert it at the cursor in the editor. Each one is replaced with the shopper&rsquo;s details when the email is sent.
                </p>
                {!html && <p className="m-0 px-3 pb-1 text-[12px] text-[#646970]">In the visual builder, a click copies the tag; paste it into a block.</p>}
                {MERGE_TAGS.map((g) => (
                  <div key={g.tag} className="px-3 py-1.5 border-b border-[#f0f0f1]">
                    <button type="button" onClick={() => insertTag(g.tag)} className="bg-transparent border-0 p-0 cursor-pointer font-mono text-[12px] text-[#2271b1] hover:text-[#135e96] text-left break-all">{g.tag}</button>
                    {copied === g.tag && <span className="ml-1.5 text-[12px] text-[#008a20]">Copied</span>}
                    <div className="text-[#646970] text-[12px] leading-[1.35]">{g.meaning}</div>
                  </div>
                ))}
                <div className="h-1.5" />
              </section>
            </aside>
          </div>
        </fieldset>
      </form>

      {preview && <PreviewModal preview={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

function PreviewModal({ preview, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-[rgba(0,0,0,0.7)] p-2 sm:p-4" role="dialog" aria-modal="true" aria-label="Email preview" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="bg-white w-full max-w-[680px] h-[calc(100dvh-1rem)] sm:h-[90vh] flex flex-col shadow-[0_5px_15px_rgba(0,0,0,.7)]">
        <div className="flex items-center justify-between gap-2 pl-4 border-b border-[#dcdcde]">
          <h2 className="m-0 py-3 text-[18px] font-semibold text-[#1d2327]">Preview</h2>
          <button type="button" onClick={onClose} aria-label="Close preview" className="w-[50px] h-[50px] shrink-0 bg-transparent border-0 border-l border-[#dcdcde] text-[#787c82] hover:text-[#2271b1] text-[22px] leading-none cursor-pointer">×</button>
        </div>
        <div className="px-4 py-3 border-b border-[#e3e4e8] text-[13px] text-[#626b77] flex flex-col gap-1 bg-white">
          <div><strong className="text-[#1d2327]">{preview.from}</strong></div>
          <div className="text-[#1d2327] text-[15px] font-bold break-words">{preview.subject}</div>
          {preview.preheader && <div className="break-words">{preview.preheader}</div>}
          <div>To: sarah.m@example.com · sample cart data</div>
        </div>
        {/* No allow-scripts and no allow-same-origin: whatever the HTML contains cannot run here. */}
        <iframe title="Email preview" sandbox="" srcDoc={preview.html} className="flex-1 w-full border-0 bg-[#f4f5f7]" />
      </div>
    </div>
  );
}
