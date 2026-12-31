"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, ConfirmDialog, DataTable, EmptyState, Field, ListViews, Modal, Notice, PageHeader, api, formatNumber, toast } from "@/components/admin/marketing/ui";
import SegmentEditor, { ColorPicker } from "./SegmentEditor";
import { describeCondition } from "./SegmentRuleBuilder";
import { useStoreCurrency } from "@/lib/useStoreCurrency";
import { LIST_COLORS } from "./constants";
import { usePerms } from "./shared";

function RuleSummary({ rules, lists }) {
  const storeCurrency = useStoreCurrency();
  const conds = rules?.conditions || [];
  if (!conds.length) return <span className="mka-list-desc">Everyone</span>;
  return (
    <span className="mka-rulesum">
      {conds.slice(0, 4).map((c, i) => (
        <span key={i} style={{ display: "contents" }}>
          {i > 0 && <span className="mka-rulejoin">{rules.match === "any" ? "or" : "and"}</span>}
          <span className="mka-rulepill">{describeCondition(c, lists, storeCurrency)}</span>
        </span>
      ))}
      {conds.length > 4 && <span className="mka-rulejoin">+{conds.length - 4} more</span>}
    </span>
  );
}

function StaticListModal({ open, list, onClose, onSaved }) {
  const [form, setForm] = useState({ name: "", description: "", color: LIST_COLORS[0] });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setForm({ name: list?.name || "", description: list?.description || "", color: list?.color || LIST_COLORS[0] });
      setError("");
    }
  }
  const save = async (e) => {
    e?.preventDefault();
    if (!form.name.trim()) {
      setError("Give the list a name.");
      return;
    }
    setBusy(true);
    try {
      const r = list?._id
        ? await api(`/api/admin/marketing/lists/${list._id}`, { method: "PATCH", body: form })
        : await api("/api/admin/marketing/lists", { method: "POST", body: { ...form, type: "static" } });
      toast.success(list?._id ? "List saved." : "List created.");
      onSaved?.(r.list);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      title={list?._id ? "Edit list" : "New list"}
      size="sm"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={save}>
            {list?._id ? "Save" : "Create list"}
          </Button>
        </>
      }
    >
      <form className="mka-form" onSubmit={save}>
        <Field label="Name" required error={error}>
          <input className="mk-input" value={form.name} maxLength={120} placeholder="e.g. Trade show 2026" onChange={(e) => setForm({ ...form, name: e.target.value })} data-autofocus />
        </Field>
        <Field label="Description" hint="Optional.">
          <input className="mk-input" value={form.description} maxLength={500} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </Field>
        <Field label="Colour">
          <ColorPicker value={form.color} onChange={(color) => setForm({ ...form, color })} />
        </Field>
        {!list?._id && <p className="mk-field-hint" style={{ margin: 0 }}>Add people from the contacts table (select, then “Add to list”), from a contact&apos;s profile, or with an import.</p>}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

export default function ListsManager() {
  const perms = usePerms();
  const [nonce, setNonce] = useState(0);
  const [res, setRes] = useState({ key: -1, data: null, error: null });
  const [tags, setTags] = useState([]);
  const [editing, setEditing] = useState(null); // { kind: "list"|"segment", item }
  const [deleting, setDeleting] = useState(null); // { item, usedBy, loading }
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState("all");

  useEffect(() => {
    const ctrl = new AbortController();
    api("/api/admin/marketing/lists", { signal: ctrl.signal })
      .then((data) => setRes({ key: nonce, data, error: null }))
      .catch((err) => err?.name !== "AbortError" && setRes((r) => ({ key: nonce, data: r.data, error: err.message })));
    return () => ctrl.abort();
  }, [nonce]);

  useEffect(() => {
    let off = false;
    api("/api/admin/marketing/contacts", { query: { withTags: 1, pageSize: 5 } })
      .then((d) => !off && setTags((d?.tags || []).map((t) => t.tag)))
      .catch(() => {});
    return () => {
      off = true;
    };
  }, []);

  const reload = () => setNonce((n) => n + 1);
  const data = res.data;
  const loading = !data && !res.error;
  const staticLists = data?.lists || [];
  const segments = data?.segments || [];

  const askDelete = async (item) => {
    setDeleting({ item, usedBy: [], loading: true });
    try {
      const r = await api(`/api/admin/marketing/lists/${item._id}`);
      setDeleting({ item, usedBy: r.usedBy || [], loading: false });
    } catch {
      setDeleting({ item, usedBy: [], loading: false });
    }
  };

  const doDelete = async () => {
    setBusy(true);
    try {
      await api(`/api/admin/marketing/lists/${deleting.item._id}`, { method: "DELETE" });
      toast.success(`${deleting.item.type === "segment" ? "Segment" : "List"} deleted.`);
      setDeleting(null);
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const rows = [...(view === "list" ? [] : segments), ...(view === "segment" ? [] : staticLists)];
  const contactsHref = (item) => (item.type === "segment" ? `/admin/marketing/contacts?segment=${item._id}` : `/admin/marketing/contacts?list=${item._id}`);
  const editItem = (item) => setEditing({ kind: item.type === "segment" ? "segment" : "list", item });

  const columns = [
    {
      key: "name",
      label: "Name",
      render: (item) => (
        <span className="mk-cell-stack">
          <span className="mka-list-namerow">
            <span className="mka-list-swatch" style={{ background: item.color }} aria-hidden="true" />
            {perms.canEdit ? (
              <button type="button" className="mka-row-title-btn" onClick={() => editItem(item)}>
                {item.name}
              </button>
            ) : (
              <Link className="mk-row-title" href={contactsHref(item)}>
                {item.name}
              </Link>
            )}
          </span>
          {item.type === "segment" ? <RuleSummary rules={item.rules} lists={staticLists} /> : null}
          {item.description && <span className="mka-list-desc">{item.description}</span>}
          {item.error && <span className="mk-field-error">These rules can&apos;t be evaluated: {item.error}</span>}
        </span>
      ),
    },
    { key: "type", label: "Type", render: (item) => (item.type === "segment" ? "Segment (rules)" : "Static list") },
    {
      key: "count",
      label: "Contacts",
      align: "right",
      render: (item) => (
        <Link href={contactsHref(item)} className="mk-num">
          {formatNumber(item.count)}
        </Link>
      ),
    },
    { key: "subscribed", label: "Subscribed", align: "right", render: (item) => (item.subscribed !== undefined ? formatNumber(item.subscribed) : null) },
  ];

  return (
    <div className="mk-page">
      <PageHeader
        title="Lists & Segments"
        breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Lists & segments" }]}
        actions={
          perms.canCreate && (
            <>
              <Button onClick={() => setEditing({ kind: "segment", item: null })}>Add New Segment</Button>
              <Button onClick={() => setEditing({ kind: "list", item: null })}>Add New List</Button>
            </>
          )
        }
      />

      {res.error && (
        <Notice tone="danger" title="Lists could not be loaded." action={<Button size="sm" onClick={reload}>Retry</Button>}>
          {res.error}
        </Notice>
      )}

      <div className="mka-main">
        <ListViews
          ariaLabel="Filter by type"
          views={[
            { id: "all", label: "All", count: data ? segments.length + staticLists.length : undefined },
            { id: "segment", label: "Segments", count: data ? segments.length : undefined },
            { id: "list", label: "Static lists", count: data ? staticLists.length : undefined },
          ]}
          value={view}
          onChange={setView}
        />
        <DataTable
          caption="Lists and segments"
          columns={columns}
          rows={rows}
          rowKey="_id"
          loading={loading}
          skeletonRows={3}
          rowActions={(item) => [
            perms.canEdit ? { key: "edit", label: "Edit", onClick: () => editItem(item) } : null,
            { key: "contacts", label: "View contacts", href: contactsHref(item) },
            perms.canDelete ? { key: "delete", label: "Delete", tone: "danger", onClick: () => askDelete(item) } : null,
          ]}
          empty={
            <EmptyState
              compact
              title={view === "list" ? "No lists yet." : view === "segment" ? "No segments yet." : "No lists or segments yet."}
              body="A segment is a saved filter whose members update themselves (e.g. “bought twice or more”); a static list holds exactly the contacts you add to it."
            />
          }
        />
      </div>

      <StaticListModal
        open={editing?.kind === "list"}
        list={editing?.item}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          reload();
        }}
      />
      <SegmentEditor
        open={editing?.kind === "segment"}
        segment={editing?.item}
        lists={staticLists}
        tags={tags}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          reload();
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        tone="danger"
        title={`Delete “${deleting?.item?.name || ""}”?`}
        body={
          deleting?.loading ? (
            "Checking where it is used…"
          ) : (
            <>
              {deleting?.item?.type === "segment"
                ? "The segment's rules are deleted. No contact is changed."
                : `The ${formatNumber(deleting?.item?.count || 0)} contacts stay; they are only taken out of this list.`}
              {deleting?.usedBy?.length > 0 && (
                <span style={{ display: "block", marginTop: 8 }}>
                  Used by:{" "}
                  {deleting.usedBy.map((u, i) => (
                    <span key={u._id}>
                      {i > 0 && ", "}
                      {u.kind} “{u.name}” ({u.status})
                    </span>
                  ))}
                  . Those will no longer include it.
                </span>
              )}
            </>
          )
        }
        confirmLabel="Delete"
        busy={busy || deleting?.loading}
        onCancel={() => setDeleting(null)}
        onConfirm={doDelete}
      />
    </div>
  );
}
