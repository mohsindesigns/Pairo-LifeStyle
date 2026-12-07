"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "react-hot-toast";
import { FileText } from "lucide-react";
import { Page, PageHeader, formatMoney } from "@/components/admin/ui";
import RequirePermission from "@/components/admin/RequirePermission";
import { RefundStatus, refundLinesText } from "@/components/admin/orders/OrderRefundsPanel";
import { PreviewLink } from "@/components/ui/preview-panel";

const TABS = [
  { key: "Pending", label: "Awaiting approval" },
  { key: "Completed", label: "Completed" },
  { key: "Rejected", label: "Rejected" },
  { key: "Failed", label: "Failed" },
  { key: "", label: "All" },
];

export default function RefundApprovalsPage() {
  const [status, setStatus] = useState("Pending");
  const [data, setData] = useState({ rows: [], counts: {}, canApprove: false, currentUserId: null });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [rejectNote, setRejectNote] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/refunds${status ? `?status=${status}` : ""}`);
      const json = await res.json();
      if (json.success) setData(json);
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    Promise.resolve().then(load);
  }, [load]);

  const review = async (row, action, reviewNote = "") => {
    setBusy(`${row.refund._id}:${action}`);
    try {
      const res = await fetch(`/api/admin/orders/${row.orderId}/refunds/${row.refund._id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reviewNote }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        toast.error(json.error || "Couldn't update the request.");
        return;
      }
      toast.success(action === "approve"
        ? `Approved — ${formatMoney(row.refund.amounts?.total, row.currency)} refunded through Stripe.`
        : "Request rejected.");
      if (json.emailError) toast.error(`Refund done, but the receipt email failed: ${json.emailError}`);
      setRejecting(null);
      setRejectNote("");
      load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <RequirePermission permission="orders.view">
      <Page>
        <PageHeader title="Refund approvals" />
        <ul className="wp-subsub" style={{ display: "flex", flexWrap: "wrap", gap: 6, listStyle: "none", padding: 0, margin: "0 0 10px" }}>
          {TABS.map((t, i) => (
            <li key={t.key || "all"}>
              <button
                type="button"
                className="wp-link"
                onClick={() => setStatus(t.key)}
                style={{ background: "none", border: 0, padding: 0, cursor: "pointer", fontWeight: status === t.key ? 600 : 400, color: status === t.key ? "#1d2327" : undefined }}
              >
                {t.label}{t.key && data.counts?.[t.key] ? ` (${data.counts[t.key]})` : ""}
              </button>
              {i < TABS.length - 1 && <span className="wp-muted"> |</span>}
            </li>
          ))}
        </ul>

        <div style={{ overflowX: "auto" }}>
          <table className="wp-list-table">
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">What&rsquo;s being refunded</th>
                <th scope="col" className="wp-hide-sm">Reason</th>
                <th scope="col" className="wp-hide-sm">Requested by</th>
                <th scope="col" className="wp-num" style={{ textAlign: "right" }}>Amount</th>
                <th scope="col">Status / action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="wp-muted">Loading…</td></tr>
              ) : data.rows.length === 0 ? (
                <tr><td colSpan={6} className="wp-muted">{status === "Pending" ? "No refund requests are waiting for approval." : "Nothing here yet."}</td></tr>
              ) : data.rows.map((row) => {
                const r = row.refund;
                const own = r.requestedBy?.staffId && String(r.requestedBy.staffId) === String(data.currentUserId);
                return (
                  <tr key={r._id}>
                    <td>
                      <Link className="wp-link wp-strong" href={`/admin/orders/${row.orderId}`}>#{row.orderNumber}</Link>
                      <div className="wp-muted wp-small">{row.customerName || row.customerEmail} · Paid {formatMoney(row.orderTotal, row.currency)}</div>
                      <div className="wp-muted wp-small">{r.receiptNumber}</div>
                    </td>
                    <td>
                      <div>{refundLinesText(r)}</div>
                      {r.restock && <div className="wp-muted wp-small">Put back in stock</div>}
                      {r.note && <div className="wp-small" style={{ fontStyle: "italic" }}>&ldquo;{r.note}&rdquo;</div>}
                    </td>
                    <td className="wp-hide-sm">{r.reason || "—"}</td>
                    <td className="wp-hide-sm">
                      {r.requestedBy?.name || "—"}
                      <div className="wp-muted wp-small">
                        {r.requestedBy?.roleName}{r.requestedAt ? ` · ${new Date(r.requestedAt).toLocaleString()}` : ""}
                      </div>
                    </td>
                    <td className="wp-num wp-strong">{formatMoney(r.amounts?.total, row.currency)}</td>
                    <td style={{ minWidth: 220 }}>
                      {r.status === "Pending" && data.canApprove && !own ? (
                        rejecting === String(r._id) ? (
                          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                            <label className="wp-label wp-small" htmlFor={`rej-${r._id}`} style={{ margin: 0 }}>Reason for rejecting</label>
                            <input id={`rej-${r._id}`} className="wp-input" value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} />
                            <div style={{ display: "flex", gap: 6 }}>
                              <button type="button" className="wp-btn" style={{ borderColor: "#b32d2e", color: "#b32d2e" }} disabled={!!busy} onClick={() => review(row, "reject", rejectNote)}>Reject</button>
                              <button type="button" className="wp-btn" disabled={!!busy} onClick={() => setRejecting(null)}>Cancel</button>
                            </div>
                          </div>
                        ) : (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                            <button type="button" className="wp-btn wp-btn-primary" disabled={!!busy} onClick={() => review(row, "approve")}>
                              {busy === `${r._id}:approve` ? "Refunding…" : "Approve & refund"}
                            </button>
                            <button type="button" className="wp-btn" style={{ borderColor: "#b32d2e", color: "#b32d2e" }} disabled={!!busy} onClick={() => setRejecting(String(r._id))}>Reject</button>
                          </div>
                        )
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
                          <RefundStatus status={r.status} />
                          {r.status === "Pending" && (
                            <span className="wp-muted wp-small">{own && data.canApprove ? "Your request — another admin must approve it." : "Waiting for an admin."}</span>
                          )}
                          {r.status !== "Pending" && r.reviewedBy?.name && (
                            <span className="wp-muted wp-small">{r.status === "Rejected" ? "Rejected" : "Approved"} by {r.reviewedBy.name}</span>
                          )}
                          {r.status === "Completed" && (
                            <PreviewLink className="wp-link wp-small" href={`/api/admin/orders/${row.orderId}/refunds/${r._id}/receipt`} title="Refund receipt">
                              <FileText size={12} aria-hidden="true" /> Receipt
                            </PreviewLink>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="wp-desc" style={{ marginTop: 12 }}>
          Admins (Orders → Refund permission) can refund straight away and approve requests. Staff with only
          Orders → Refund Request can submit requests. Nobody can approve their own request. Set this under Settings → Roles.
        </p>
      </Page>
    </RequirePermission>
  );
}
