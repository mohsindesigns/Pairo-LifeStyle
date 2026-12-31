"use client";

// Store › Abandoned Carts › Reminder emails: the reminder emails in the order they go out, each
// with its on/off switch and 30-day numbers, and the "Last 30 days" summary.
import { useCallback, useEffect, useMemo, useState } from "react";
import Select from "@/components/ui/Select";
import Link from "next/link";
import { useSession } from "next-auth/react";
import AdminPageLayout from "@/components/admin/AdminPageLayout";
import RequirePermission from "@/components/admin/RequirePermission";
import { WP, ViewsBar } from "@/components/admin/wp";
import { Notice, RowActions, ToggleRow } from "@/components/admin/wp-list";
import { CartsNavTabs, Switch, SendingNotices } from "@/components/admin/cart-reminders/parts";
import { usePopup } from "@/context/PopupContext";
import { can } from "@/lib/rbac";
import { delayText } from "@/lib/cartReminders/content";
import { useStoreCurrency } from "@/lib/useStoreCurrency";
import { formatPriceFixed } from "@/lib/money";

export default function ReminderEmailsPage() {
  return (
    <RequirePermission permission="orders.view">
      <ReminderEmails />
    </RequirePermission>
  );
}

function ReminderEmails() {
  // Recovered revenue in the store currency: "$1,234.50" / "Rs 39,200".
  const storeCurrency = useStoreCurrency();
  const money = (n) => formatPriceFixed(Number(n) || 0, storeCurrency);
  const { data: session } = useSession();
  const canEdit = can(session?.user, "orders.update");
  const { showConfirm, showPrompt } = usePopup();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [view, setView] = useState("all");
  const [selected, setSelected] = useState([]);
  const [bulk, setBulk] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/abandoned-carts/reminders", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not load the reminder emails.");
      setData(json);
      setNow(Date.now());
      setSelected([]);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 0);
    // Keeps "Last check: … ago / Next check in …" current while the screen stays open.
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      clearTimeout(t);
      clearInterval(tick);
    };
  }, [load]);

  const all = useMemo(() => data?.reminders || [], [data]);
  const rows = view === "all" ? all : all.filter((r) => (view === "active" ? r.active : !r.active));
  const counts = { all: all.length, active: all.filter((r) => r.active).length, inactive: all.filter((r) => !r.active).length };

  const act = async (ids, action) => {
    const res = await fetch("/api/admin/abandoned-carts/reminders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, action }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || "That didn't work.");
      return false;
    }
    const n = json.count;
    setNotice(action === "delete" ? `${n} email${n === 1 ? "" : "s"} deleted.` : action === "on" ? `${n} email${n === 1 ? "" : "s"} turned on.` : `${n} email${n === 1 ? "" : "s"} turned off.`);
    load();
    return true;
  };

  const toggle = async (r, on) => {
    // Optimistic: the switch moves at once.
    setData((d) => ({ ...d, reminders: d.reminders.map((x) => (x._id === r._id ? { ...x, active: on } : x)) }));
    const ok = await act([r._id], on ? "on" : "off");
    if (!ok) load();
  };

  const remove = async (r) => {
    if (await showConfirm(`Delete “${r.name}”? Carts that would have received it move on to the next active email. This cannot be undone.`)) act([r._id], "delete");
  };

  const duplicate = async (r) => {
    const res = await fetch("/api/admin/abandoned-carts/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ duplicateOf: r._id }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return setError(json.error || "Could not duplicate the email.");
    setNotice(`“${json.reminder.name}” created. It is inactive until you turn it on.`);
    load();
  };

  const sendTest = async (r) => {
    const to = await showPrompt("Send a test of this email (with sample cart data) to:", session?.user?.email || "", "Send test email");
    if (!to) return;
    try {
      const full = await fetch(`/api/admin/abandoned-carts/reminders/${r._id}`, { cache: "no-store" }).then((x) => x.json());
      const res = await fetch("/api/admin/abandoned-carts/reminders/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to, email: full.reminder }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "The test was not sent.");
      if (json.status !== "sent") throw new Error(json.error || `The test was not sent (${json.skipReason || json.status}).`);
      setNotice(json.sandbox ? `Test recorded for ${to}, but not delivered: the mail server (SMTP) is not configured.` : `Test email sent to ${to}.`);
    } catch (e) {
      setError(e.message);
    }
  };

  const applyBulk = async () => {
    if (!bulk || !selected.length) return;
    if (bulk === "delete" && !(await showConfirm(`Delete ${selected.length} email${selected.length === 1 ? "" : "s"}? This cannot be undone.`))) return;
    await act(selected, bulk);
    setBulk("");
  };

  const allOn = rows.length > 0 && selected.length === rows.length;
  const pick = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const th = `${WP.th} text-[13px]`;
  const s = data?.summary;
  const itemsText = `${rows.length} item${rows.length === 1 ? "" : "s"}`;
  const notEmailedParts = s
    ? [
        s.notEmailed.ordered && `${s.notEmailed.ordered} shopper${s.notEmailed.ordered === 1 ? "" : "s"} ordered before the first email`,
        s.notEmailed.unsubscribed && `${s.notEmailed.unsubscribed} address${s.notEmailed.unsubscribed === 1 ? "" : "es"} had unsubscribed`,
        s.notEmailed.excluded && `${s.notEmailed.excluded} ${s.notEmailed.excluded === 1 ? "was" : "were"} on the Exclude list`,
        s.notEmailed.frequency && `${s.notEmailed.frequency} hit the limit of one sequence per address`,
        s.notEmailed.notOptedIn && `${s.notEmailed.notOptedIn} had not agreed to marketing emails`,
      ].filter(Boolean)
    : [];
  const notEmailed = s ? Object.values(s.notEmailed).reduce((a, b) => a + b, 0) : 0;

  return (
    <AdminPageLayout title="Abandoned Carts" addNewLink={canEdit ? "/admin/abandoned-carts/emails/new" : undefined} addNewLabel="Add New Email">
      <CartsNavTabs active="emails" />
      <p className="mt-1 mb-2.5 text-[13px] leading-[1.5] text-[#50575e] max-w-[900px]">
        Emails sent automatically to shoppers who entered their email at checkout but didn&rsquo;t place the order. Each active email is sent once per cart, in order of its delay. Emails stop as soon as the shopper places an order.
      </p>
      <SendingNotices status={data?.status} now={now} />
      {notice && <Notice type="success" onDismiss={() => setNotice("")}>{notice}</Notice>}
      {error && <Notice type="error" onDismiss={() => setError("")}>{error}</Notice>}

      <div className="flex items-center gap-2 mt-2.5">
        <ViewsBar
          items={[
            { key: "all", label: "All", count: counts.all },
            { key: "active", label: "Active", count: counts.active },
            { key: "inactive", label: "Inactive", count: counts.inactive },
          ]}
          active={view}
          onSelect={(k) => { setView(k); setSelected([]); }}
        />
        <span className="ml-auto mb-2.5 text-[13px] text-[#50575e] md:hidden">{itemsText}</span>
      </div>

      <div className="hidden md:flex items-center gap-1.5 mb-2">
        <label className="sr-only" htmlFor="re-bulk">Bulk actions</label>
        <Select id="re-bulk" value={bulk} onChange={(e) => setBulk(e.target.value)} className={WP.select} disabled={!canEdit}>
          <option value="">Bulk actions</option>
          <option value="on">Turn on</option>
          <option value="off">Turn off</option>
          <option value="delete">Delete</option>
        </Select>
        <button type="button" onClick={applyBulk} className={WP.btnSecondary} disabled={!canEdit}>Apply</button>
        <span className="ml-auto text-[13px] text-[#50575e]">{itemsText}</span>
      </div>

      <div className={WP.card}>
        <table className={`wp-list-table ${WP.table}`}>
          <thead>
            <tr>
              <th className={`${WP.th} check-column w-[28px]`}>
                <input type="checkbox" aria-label="Select all" checked={allOn} onChange={() => setSelected(allOn ? [] : rows.map((r) => r._id))} />
              </th>
              <th className={`${th} column-primary md:w-[270px]`}>Email</th>
              <th className={th}>Sends</th>
              <th className={th}>Discount</th>
              <th className={th}>Content</th>
              <th className={th}>Status</th>
              <th className={`${th} text-right`}>Sent</th>
              <th className={`${th} text-right`}>Orders recovered</th>
              <th className={`${th} text-right`}>Revenue</th>
            </tr>
          </thead>
          <tbody>
            {!data ? (
              <tr><td colSpan={9} className={`${WP.td} ${WP.muted}`}>Loading reminder emails…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={9} className={`${WP.td} ${WP.muted}`}>
                No reminder emails{view !== "all" ? " in this view" : ""}. {canEdit && <Link href="/admin/abandoned-carts/emails/new" className="text-[#2271b1]">Add one</Link>}
              </td></tr>
            ) : rows.map((r, i) => (
              <tr key={r._id} className={`group ${WP.rowHover}`}>
                <td className={`${WP.td} check-column`}>
                  <input type="checkbox" aria-label={`Select ${r.name}`} checked={selected.includes(r._id)} onChange={() => pick(r._id)} />
                </td>
                <td className={`${WP.td} column-primary`}>
                  <ToggleRow />
                  <Link href={`/admin/abandoned-carts/emails/${r._id}`} className="font-semibold text-[14px] md:text-[14px] text-[#2271b1] hover:text-[#135e96] break-words">{r.name}</Link>
                  <RowActions actions={[
                    { label: "Edit", href: `/admin/abandoned-carts/emails/${r._id}` },
                    canEdit && { label: "Duplicate", onClick: () => duplicate(r) },
                    canEdit && { label: "Send test", onClick: () => sendTest(r) },
                    canEdit && { label: "Delete", onClick: () => remove(r), danger: true },
                  ]} />
                </td>
                <td data-colname="Sends" className={WP.td}>{delayText(r.delay)} after{i === 0 && view === "all" ? " the cart is left" : ""}</td>
                <td data-colname="Discount" className={WP.td}>{r.discountText}</td>
                <td data-colname="Content" className={WP.td}>{r.contentMode === "html" ? "HTML" : "Visual"}</td>
                <td data-colname="Status" className={WP.td}>
                  <Switch
                    checked={r.active}
                    disabled={!canEdit}
                    onChange={(on) => toggle(r, on)}
                    srLabel={`${r.name}: ${r.active ? "active, click to turn off" : "inactive, click to turn on"}`}
                    label={r.active ? "Active" : "Inactive"}
                  />
                </td>
                <td data-colname="Sent" className={`${WP.td} md:text-right`}>{r.stats.sent}</td>
                <td data-colname="Orders recovered" className={`${WP.td} md:text-right`}>{r.stats.orders}</td>
                <td data-colname="Revenue" className={`${WP.td} md:text-right font-semibold text-[#1d2327]`}>{money(r.stats.revenue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hidden md:block mt-2.5 mb-0 text-[13px] text-[#646970]">
        Sent, orders and revenue cover the last 30 days. An order counts as recovered when the shopper orders within 7 days of clicking a reminder email.
      </p>

      <section className={`${WP.card} mt-5`}>
        <h2 className="m-0 px-3 py-2 md:py-2 border-b border-[#c3c4c7] text-[14px] font-semibold text-[#1d2327]">Last 30 days</h2>
        <div className="grid grid-cols-2 md:grid-cols-5">
          {[
            ["Carts left", s ? s.cartsLeft : "–"],
            ["Emails sent", s ? s.emailsSent : "–"],
            ["Orders recovered", s ? s.ordersRecovered : "–"],
            ["Revenue recovered", s ? money(s.revenue) : "–"],
            ["Recovery rate", s ? `${s.recoveryRate}%` : "–"],
          ].map(([label, value], idx) => (
            <div
              key={label}
              className={`p-3 md:px-3 md:py-3.5 border-[#f0f0f1] max-md:border-b ${idx % 2 ? "max-md:border-l" : ""} ${idx ? "md:border-l" : ""}`}
            >
              <div className="text-[#646970] text-[13px]">{label}</div>
              <div className="text-[20px] md:text-[22px] text-[#1d2327] mt-0.5 md:mt-1">{value}</div>
            </div>
          ))}
        </div>
        {s && (
          <p className="hidden md:block m-0 px-3 pb-3 text-[13px] text-[#646970]">
            Recovery rate = orders recovered ÷ carts left ({s.ordersRecovered} ÷ {s.cartsLeft}).
            {notEmailed > 0 && ` ${notEmailed} cart${notEmailed === 1 ? " was" : "s were"} not emailed: ${notEmailedParts.join(", ")}.`}
          </p>
        )}
      </section>
    </AdminPageLayout>
  );
}
