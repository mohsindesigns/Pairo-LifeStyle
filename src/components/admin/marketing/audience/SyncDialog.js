"use client";

import { useState } from "react";
import { CircleCheck, RefreshCw } from "lucide-react";
import { Button, Modal, Notice, api, formatNumber, toast } from "@/components/admin/marketing/ui";
import { SOURCES } from "@/lib/marketing/sources";

/** Per-category rows from syncAllContacts(): { categories: { type: { label, scanned, created, updated } }, totals }. */
function resultRows(result) {
  const cats = result?.categories;
  if (!cats || typeof cats !== "object") return [];
  return Object.entries(cats)
    .filter(([, v]) => v && typeof v === "object")
    .map(([k, v]) => ({
      key: k,
      label: SOURCES[k]?.label || v.label || k,
      scanned: Number(v.scanned) || 0,
      created: Number(v.created) || 0,
      updated: Number(v.updated) || 0,
    }))
    .filter((r) => r.scanned || r.created || r.updated);
}

/** "Sync contacts": runs the backfill from every source and shows what it found. */
export default function SyncDialog({ open, onClose, onDone }) {
  const [state, setState] = useState({ phase: "idle", result: null, ms: 0, error: null });
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) setState({ phase: "idle", result: null, ms: 0, error: null });
  }

  const run = async () => {
    setState({ phase: "running", result: null, ms: 0, error: null });
    try {
      const res = await api("/api/admin/marketing/contacts/sync", { method: "POST", body: {} });
      setState({ phase: "done", result: res?.result || {}, ms: res?.ms || 0, error: null });
      toast.success("Contacts synced.");
      onDone?.();
    } catch (err) {
      setState({ phase: "error", result: null, ms: 0, error: err.message });
    }
  };

  const rows = resultRows(state.result);
  const running = state.phase === "running";
  return (
    <Modal
      open={open}
      onClose={running ? undefined : onClose}
      title="Sync contacts"
      size="md"
      closeOnBackdrop={!running}
      footer={
        state.phase === "done" ? (
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button onClick={onClose} disabled={running}>
              Cancel
            </Button>
            <Button variant="primary" icon={RefreshCw} loading={running} onClick={run}>
              {state.phase === "error" ? "Try again" : running ? "Syncing…" : "Run sync"}
            </Button>
          </>
        )
      }
    >
      <div className="mka-form">
        {state.phase !== "done" && (
          <>
            <p className="mk-muted" style={{ margin: 0 }}>
              Looks through orders, customer accounts, newsletter sign-ups and every form (contact page, custom jacket, corporate gifting,
              affiliate, product questions, abandoned checkouts) and adds anyone who is missing, each in the right category.
            </p>
            <Notice tone="info">
              Safe to run any time: it only adds what is new, and it never subscribes anyone who did not opt in themselves.
            </Notice>
          </>
        )}
        {running && (
          <div role="status" aria-live="polite">
            <div className="mk-progress" aria-hidden="true">
              <span style={{ width: "100%", animation: "mk-pulse 1.4s ease-in-out infinite" }} />
            </div>
            <p className="mk-muted" style={{ margin: "8px 0 0" }}>
              Syncing… this can take a minute on a large store. Keep this window open.
            </p>
          </div>
        )}
        {state.phase === "error" && (
          <Notice tone="danger" title="The sync did not finish">
            {state.error}
          </Notice>
        )}
        {state.phase === "done" && (
          <>
            <Notice tone="success" title="Sync finished">
              {formatNumber(state.result?.totals?.created || 0)} new contact{state.result?.totals?.created === 1 ? "" : "s"},{" "}
              {formatNumber(state.result?.totals?.updated || 0)} updated
              {state.ms ? ` (${(state.ms / 1000).toFixed(1)} s)` : ""}. Contacts and their categories are up to date.
            </Notice>
            {rows.length > 0 ? (
              <div className="mka-mini-wrap">
                <table className="mka-mini-table">
                  <thead>
                    <tr>
                      <th scope="col">Category</th>
                      <th scope="col" style={{ textAlign: "right" }}>
                        Found
                      </th>
                      <th scope="col" style={{ textAlign: "right" }}>
                        New
                      </th>
                      <th scope="col" style={{ textAlign: "right" }}>
                        Updated
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.key}>
                        <td>{r.label}</td>
                        <td style={{ textAlign: "right" }} className="mk-num">
                          {formatNumber(r.scanned)}
                        </td>
                        <td style={{ textAlign: "right" }} className="mk-num">
                          {formatNumber(r.created)}
                        </td>
                        <td style={{ textAlign: "right" }} className="mk-num">
                          {formatNumber(r.updated)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mk-muted" style={{ margin: 0, display: "flex", gap: 6, alignItems: "center" }}>
                <CircleCheck aria-hidden="true" style={{ width: 16, height: 16, color: "var(--mk-success)" }} /> Nothing to sync: no leads or customers were found.
              </p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
