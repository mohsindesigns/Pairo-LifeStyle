"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { X } from "lucide-react";
import {
  BulkActions,
  Button,
  ConfirmDialog,
  ListViews,
  DataTable,
  EmptyState,
  Field,
  Modal,
  Notice,
  PageHeader,
  RelativeTime,
  SearchInput,
  StatusBadge,
  api,
  formatDate,
  formatNumber,
  toast,
} from "@/components/admin/marketing/ui";
import { SOURCES, SOURCE_TYPES, CONTACT_STATUSES, CONTACT_STATUS_LABELS } from "@/lib/marketing/sources";
import AddContactModal from "./AddContactModal";
import SyncDialog from "./SyncDialog";
import { Avatar, CategoryBadges, STATUS_DOT, TagInput, displayName, downloadPost, money, usePerms } from "./shared";
import { useStoreCurrency } from "@/lib/useStoreCurrency";
import Select from "@/components/ui/Select";

const PAGE_SIZE = 25;
const FILTER_KEYS = ["q", "category", "status", "tag", "list", "segment"];

// API sort <-> DataTable sort
function toTableSort(s) {
  if (s === "newest") return { key: "added", dir: "desc" };
  if (s === "oldest") return { key: "added", dir: "asc" };
  const desc = s.startsWith("-");
  const key = desc ? s.slice(1) : s;
  return { key: key === "name" ? "email" : key, dir: desc ? "desc" : "asc" };
}
function fromTableSort({ key, dir }) {
  if (key === "added") return dir === "desc" ? "newest" : "oldest";
  return dir === "desc" ? `-${key}` : key;
}

function readFilters(sp) {
  return {
    q: sp.get("q") || "",
    category: SOURCE_TYPES.includes(sp.get("category")) ? sp.get("category") : "all",
    status: CONTACT_STATUSES.includes(sp.get("status")) ? sp.get("status") : "all",
    tag: sp.get("tag") || "",
    list: sp.get("list") || "",
    segment: sp.get("segment") || "",
    sort: sp.get("sort") || "newest",
    page: Math.max(1, parseInt(sp.get("page") || "1", 10) || 1),
  };
}

function filterQuery(f) {
  const q = {};
  for (const k of FILTER_KEYS) if (f[k] && f[k] !== "all") q[k] = f[k];
  return q;
}

export default function ContactsBrowser() {
  const sp = useSearchParams();
  const storeCurrency = useStoreCurrency();
  const router = useRouter();
  const pathname = usePathname();
  const perms = usePerms();
  const filters = useMemo(() => readFilters(sp), [sp]);
  const filterKey = JSON.stringify(filterQuery(filters));

  const [nonce, setNonce] = useState(0);
  const requestKey = `${sp.toString()}#${nonce}`;
  const [res, setRes] = useState({ key: null, data: null, error: null });
  const [lists, setLists] = useState({ lists: [], segments: [], loaded: false });
  const [listsNonce, setListsNonce] = useState(0);

  // selection (reset whenever the filters change)
  const [selected, setSelected] = useState([]);
  const [allMatching, setAllMatching] = useState(false);
  const [selKey, setSelKey] = useState(filterKey);
  if (selKey !== filterKey) {
    setSelKey(filterKey);
    setSelected([]);
    setAllMatching(false);
  }

  const [dialog, setDialog] = useState(null); // add | sync | tag | untag | add_to_list | remove_from_list | unsubscribe | delete
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    const f = readFilters(new URLSearchParams(requestKey.split("#")[0]));
    api("/api/admin/marketing/contacts", {
      query: { ...filterQuery(f), sort: f.sort, page: f.page, pageSize: PAGE_SIZE, withTags: 1 },
      signal: ctrl.signal,
    })
      .then((data) => setRes({ key: requestKey, data, error: null }))
      .catch((err) => {
        if (err?.name !== "AbortError") setRes((r) => ({ key: requestKey, data: r.data, error: err.message }));
      });
    return () => ctrl.abort();
  }, [requestKey]);

  useEffect(() => {
    let cancelled = false;
    api("/api/admin/marketing/lists")
      .then((d) => !cancelled && setLists({ lists: d.lists || [], segments: d.segments || [], loaded: true }))
      .catch(() => !cancelled && setLists((l) => ({ ...l, loaded: true })));
    return () => {
      cancelled = true;
    };
  }, [listsNonce]);

  const data = res.data;
  const loading = res.key !== requestKey;
  const firstLoad = !data && !res.error;
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  const setFilters = useCallback(
    (patch, { keepPage = false } = {}) => {
      const next = new URLSearchParams(sp.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined || v === null || v === "" || v === "all" || (k === "sort" && v === "newest") || (k === "page" && Number(v) <= 1)) next.delete(k);
        else next.set(k, String(v));
      }
      if (!keepPage && !("page" in patch)) next.delete("page");
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [sp, router, pathname]
  );

  const counts = data?.counts || { categories: {}, statuses: {} };
  const hasFilters = FILTER_KEYS.some((k) => filters[k] && filters[k] !== "all");
  const rows = data?.contacts || [];
  const total = data?.total || 0;
  const tagOptions = (data?.tags || []).map((t) => t.tag);
  const listValue = filters.segment ? `segment:${filters.segment}` : filters.list ? `list:${filters.list}` : "";
  const activeList = [...lists.lists, ...lists.segments].find((l) => l._id === (filters.segment || filters.list));

  const selectionCount = allMatching ? total : selected.length;
  const bulkTarget = allMatching ? { filter: filterQuery(filters) } : { ids: selected };
  const pageAllSelected = rows.length > 0 && rows.every((r) => selected.includes(r._id));

  const runBulk = async (action, extra = {}) => {
    setBusy(true);
    try {
      const r = await api("/api/admin/marketing/contacts/bulk", { method: "POST", body: { action, ...bulkTarget, ...extra } });
      const verb = {
        tag: "Tagged",
        untag: "Untagged",
        add_to_list: "Added to the list:",
        remove_from_list: "Removed from the list:",
        unsubscribe: "Unsubscribed",
        delete: "Erased",
      }[action];
      toast.success(`${verb} ${formatNumber(r.modified)} of ${formatNumber(r.matched)} contact${r.matched === 1 ? "" : "s"}.`);
      setDialog(null);
      setSelected([]);
      setAllMatching(false);
      reload();
      if (action.includes("list")) setListsNonce((n) => n + 1);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const exportSelection = async () => {
    try {
      await downloadPost("/api/admin/marketing/contacts/export", bulkTarget, "contacts.csv");
    } catch (err) {
      toast.error(err.message);
    }
  };

  const exportHref = useMemo(() => {
    const q = new URLSearchParams(filterQuery(filters)).toString();
    return `/api/admin/marketing/contacts/export${q ? `?${q}` : ""}`;
  }, [filters]);

  const columns = [
    {
      key: "email",
      label: "Contact",
      sortable: true,
      render: (c) => {
        const name = displayName(c);
        return (
          <span className="mka-person">
            <Avatar contact={c} />
            <span className="mka-person-text">
              <Link href={`/admin/marketing/contacts/${c._id}`} className="mka-person-name" onClick={(e) => e.stopPropagation()}>
                {name || c.email}
              </Link>
              {name && <span className="mka-person-email" title={c.email}>{c.email}</span>}
            </span>
          </span>
        );
      },
    },
    { key: "categories", label: "Categories", render: (c) => <CategoryBadges types={c.categories} /> },
    { key: "status", label: "Status", render: (c) => <StatusBadge status={c.status} /> },
    {
      key: "spent",
      label: "Orders",
      sortable: true,
      defaultDir: "desc",
      align: "right",
      render: (c) =>
        c.orders > 0 ? (
          <span className="mk-num">
            {formatNumber(c.orders)}
            <span className="mka-sub">{money(c.spent, storeCurrency)}</span>
          </span>
        ) : (
          <span className="mk-muted">0</span>
        ),
    },
    { key: "activity", label: "Last activity", sortable: true, defaultDir: "desc", render: (c) => <RelativeTime date={c.lastActivityAt} className="mka-nowrap" /> },
    { key: "added", label: "Added", sortable: true, defaultDir: "desc", hideOnMobile: true, render: (c) => <span className="mka-nowrap">{formatDate(c.createdAt)}</span> },
  ];

  const statusViews = [{ id: "all", label: "All", count: counts.statuses.all }, ...CONTACT_STATUSES.map((s) => ({ id: s, label: CONTACT_STATUS_LABELS[s], count: counts.statuses[s] }))];

  const emptyAll = !loading && !res.error && data && !hasFilters && counts.categories.all === 0;
  const pageTitle = filters.category !== "all" ? SOURCES[filters.category].label : "Contacts";

  const bulkOptions = [
    ...(perms.canEdit
      ? [
          { value: "tag", label: "Add tags" },
          { value: "untag", label: "Remove tags" },
          { value: "add_to_list", label: "Add to list" },
          { value: "remove_from_list", label: "Remove from list" },
          { value: "unsubscribe", label: "Unsubscribe" },
          { value: "export", label: "Export to CSV" },
        ]
      : []),
    ...(perms.canDelete ? [{ value: "delete", label: "Delete permanently" }] : []),
  ];
  const applyBulk = (v) => {
    if (v === "export") exportSelection();
    else setDialog(v);
  };

  const toolbar = (
    <>
      {bulkOptions.length > 0 && <BulkActions options={bulkOptions} onApply={applyBulk} selectedCount={selectionCount} />}
      <div className="mk-filters">
        <Select className="mk-select mk-select--auto" aria-label="Filter by category" value={filters.category} onChange={(e) => setFilters({ category: e.target.value })}>
          <option value="all">All categories</option>
          {SOURCE_TYPES.map((t) => (
            <option key={t} value={t}>
              {SOURCES[t].label} ({counts.categories[t] === undefined ? "–" : formatNumber(counts.categories[t])})
            </option>
          ))}
        </Select>
        <Select className="mk-select mk-select--auto" aria-label="Filter by tag" value={filters.tag} onChange={(e) => setFilters({ tag: e.target.value })}>
          <option value="">All tags</option>
          {filters.tag && !tagOptions.includes(filters.tag) && <option value={filters.tag}>{filters.tag}</option>}
          {(data?.tags || []).map((t) => (
            <option key={t.tag} value={t.tag}>
              {t.tag} ({formatNumber(t.count)})
            </option>
          ))}
        </Select>
        <Select
          className="mk-select mk-select--auto"
          aria-label="Filter by list or segment"
          value={listValue}
          onChange={(e) => {
            const [kind, id] = e.target.value.split(":");
            setFilters({ list: kind === "list" ? id : "", segment: kind === "segment" ? id : "" });
          }}
        >
          <option value="">All lists &amp; segments</option>
          {listValue && !activeList && lists.loaded && <option value={listValue}>Deleted list</option>}
          {lists.lists.length > 0 && (
            <optgroup label="Lists">
              {lists.lists.map((l) => (
                <option key={l._id} value={`list:${l._id}`}>
                  {l.name} ({formatNumber(l.count)})
                </option>
              ))}
            </optgroup>
          )}
          {lists.segments.length > 0 && (
            <optgroup label="Segments">
              {lists.segments.map((l) => (
                <option key={l._id} value={`segment:${l._id}`}>
                  {l.name} ({formatNumber(l.count)})
                </option>
              ))}
            </optgroup>
          )}
        </Select>
        {hasFilters && (
          <Button size="sm" variant="ghost" onClick={() => setFilters({ q: "", category: "all", status: "all", tag: "", list: "", segment: "" })}>
            Clear filters
          </Button>
        )}
      </div>
    </>
  );

  return (
    <div className="mk-page">
      <PageHeader
        title={pageTitle}
        breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Contacts", href: filters.category !== "all" ? "/admin/marketing/contacts" : undefined }, ...(filters.category !== "all" ? [{ label: SOURCES[filters.category].label }] : [])]}
        actions={
          <>
            {perms.canCreate && (
              <Button onClick={() => setDialog("add")}>
                Add New Contact
              </Button>
            )}
            {perms.canCreate && <Button href="/admin/marketing/contacts/import">Import</Button>}
            {perms.canEdit && (
              <a className="mk-btn" href={exportHref} download title="Download every contact matching these filters as CSV">
                Export
              </a>
            )}
            {perms.canEdit && <Button onClick={() => setDialog("sync")}>Sync contacts</Button>}
          </>
        }
      />

      <div className="mka-main">
        <ListViews
          views={statusViews}
          value={filters.status}
          onChange={(id) => setFilters({ status: id })}
          search={<SearchInput value={filters.q} onChange={(v) => setFilters({ q: v.trim() })} placeholder="" ariaLabel="Search contacts" buttonLabel="Search Contacts" />}
        />

        {selectionCount > 0 && !allMatching && pageAllSelected && total > rows.length && (
          <Notice tone="info">
            All {formatNumber(rows.length)} contacts on this page are selected.{" "}
            <button type="button" className="mka-linkbtn" onClick={() => setAllMatching(true)}>
              Select all {formatNumber(total)} matching contacts
            </button>
          </Notice>
        )}
        {allMatching && (
          <Notice tone="info">
            All {formatNumber(total)} matching contacts are selected.{" "}
            <button
              type="button"
              className="mka-linkbtn"
              onClick={() => {
                setSelected([]);
                setAllMatching(false);
              }}
            >
              Clear selection
            </button>
          </Notice>
        )}

        {res.error && !loading && (
          <Notice tone="danger" title="Contacts could not be loaded." action={<Button size="sm" onClick={reload}>Retry</Button>}>
            {res.error}
          </Notice>
        )}

        {emptyAll ? (
          <div className="mk-card">
            <EmptyState
              title="No contacts yet"
              body="Sync everyone who already bought, signed up or filled in a form, import a CSV, or add someone by hand."
              action={
                <div className="mk-row" style={{ justifyContent: "center" }}>
                  {perms.canEdit && (
                    <Button variant="primary" onClick={() => setDialog("sync")}>
                      Sync contacts
                    </Button>
                  )}
                  {perms.canCreate && <Button href="/admin/marketing/contacts/import">Import CSV</Button>}
                </div>
              }
            />
          </div>
        ) : (
          <DataTable
            caption="Contacts"
            columns={columns}
            rows={rows}
            rowKey="_id"
            loading={firstLoad}
            toolbar={toolbar}
            selectable={perms.canEdit || perms.canDelete}
            selected={selected}
            onSelectChange={(keys) => {
              setSelected(keys);
              setAllMatching(false);
            }}
            sort={toTableSort(filters.sort)}
            onSortChange={(s) => setFilters({ sort: fromTableSort(s) }, { keepPage: false })}
            page={filters.page}
            pageSize={PAGE_SIZE}
            total={total}
            onPageChange={(p) => {
              setFilters({ page: p });
              if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            rowActions={(c) => [
              { key: "edit", label: "Edit", href: `/admin/marketing/contacts/${c._id}` },
              perms.canEdit && c.status === "subscribed"
                ? {
                    key: "unsub",
                    label: "Unsubscribe",
                    onClick: () => {
                      setSelected([c._id]);
                      setAllMatching(false);
                      setDialog("unsubscribe");
                    },
                  }
                : null,
              perms.canDelete
                ? {
                    key: "delete",
                    label: "Delete permanently",
                    tone: "danger",
                    onClick: () => {
                      setSelected([c._id]);
                      setAllMatching(false);
                      setDialog("delete");
                    },
                  }
                : null,
            ]}
            empty={
              <EmptyState
                compact
                title="No contacts found."
                body={filters.q ? `Nothing matches “${filters.q}”.` : undefined}
                action={
                  hasFilters ? (
                    <Button size="sm" onClick={() => setFilters({ q: "", category: "all", status: "all", tag: "", list: "", segment: "" })}>
                      Clear filters
                    </Button>
                  ) : null
                }
              />
            }
          />
        )}
      </div>

      <AddContactModal
        open={dialog === "add"}
        onClose={() => setDialog(null)}
        lists={lists.lists}
        tagSuggestions={tagOptions}
        onCreated={(c) => {
          setDialog(null);
          reload();
          if (c?._id) router.push(`/admin/marketing/contacts/${c._id}`);
        }}
      />
      <SyncDialog open={dialog === "sync"} onClose={() => setDialog(null)} onDone={reload} />
      <BulkTagDialog
        open={dialog === "tag" || dialog === "untag"}
        mode={dialog}
        count={selectionCount}
        suggestions={tagOptions}
        busy={busy}
        onClose={() => setDialog(null)}
        onSubmit={(tags) => runBulk(dialog, { tags })}
      />
      <BulkListDialog
        open={dialog === "add_to_list" || dialog === "remove_from_list"}
        mode={dialog}
        count={selectionCount}
        lists={lists.lists}
        busy={busy}
        onClose={() => setDialog(null)}
        onListCreated={() => setListsNonce((n) => n + 1)}
        onSubmit={(listId) => runBulk(dialog, { listId })}
      />
      <ConfirmDialog
        open={dialog === "unsubscribe"}
        tone="danger"
        title={`Unsubscribe ${formatNumber(selectionCount)} contact${selectionCount === 1 ? "" : "s"}?`}
        body="They will stop getting marketing email right away. Only they can opt back in (from the email preferences page or a sign-up form). Bounced and complained contacts stay as they are."
        confirmLabel="Unsubscribe"
        busy={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() => runBulk("unsubscribe")}
      />
      <ConfirmDialog
        open={dialog === "delete"}
        tone="danger"
        title={`Permanently erase ${formatNumber(selectionCount)} contact${selectionCount === 1 ? "" : "s"}?`}
        body={
          <>
            Their name, phone, categories, tags, notes, activity and email history are deleted for good (a GDPR erase). An anonymous
            record is kept so the same address cannot be imported or added as subscribed again. Orders and customer accounts are not
            touched.
          </>
        }
        confirmLabel="Erase contacts"
        requireText={selectionCount > 1 ? "DELETE" : undefined}
        busy={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() => runBulk("delete", { confirm: true })}
      />
    </div>
  );
}

function BulkTagDialog({ open, mode, count, suggestions, busy, onClose, onSubmit }) {
  const [tags, setTags] = useState([]);
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) setTags([]);
  }
  const adding = mode === "tag";
  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      title={adding ? `Tag ${formatNumber(count)} contact${count === 1 ? "" : "s"}` : `Remove tags from ${formatNumber(count)} contact${count === 1 ? "" : "s"}`}
      size="sm"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!tags.length} onClick={() => onSubmit(tags)}>
            {adding ? "Add tags" : "Remove tags"}
          </Button>
        </>
      }
    >
      <Field label="Tags" hint={adding ? "Tags are lowercase. Press Enter after each one." : "Pick the tags to take off."}>
        <TagInput id="bulk-tags" value={tags} onChange={setTags} suggestions={suggestions} />
      </Field>
    </Modal>
  );
}

function BulkListDialog({ open, mode, count, lists, busy, onClose, onSubmit, onListCreated }) {
  const [listId, setListId] = useState("");
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setListId("");
      setNewName("");
    }
  }
  const adding = mode === "add_to_list";
  const createList = async () => {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const r = await api("/api/admin/marketing/lists", { method: "POST", body: { name: newName.trim(), type: "static" } });
      onListCreated?.();
      setListId(r.list._id);
      setNewName("");
      toast.success(`List “${r.list.name}” created.`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCreating(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      title={adding ? `Add ${formatNumber(count)} contact${count === 1 ? "" : "s"} to a list` : `Remove ${formatNumber(count)} contact${count === 1 ? "" : "s"} from a list`}
      size="sm"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!listId} onClick={() => onSubmit(listId)}>
            {adding ? "Add to list" : "Remove from list"}
          </Button>
        </>
      }
    >
      <div className="mka-form">
        <Field label="List">
          <Select className="mk-select" value={listId} onChange={(e) => setListId(e.target.value)}>
            <option value="">Choose a list…</option>
            {lists.map((l) => (
              <option key={l._id} value={l._id}>
                {l.name} ({formatNumber(l.count)})
              </option>
            ))}
          </Select>
        </Field>
        {adding && (
          <Field label="Or create a new list">
            <div className="mka-inline">
              <input
                className="mk-input"
                value={newName}
                placeholder="List name"
                maxLength={120}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    createList();
                  }
                }}
              />
              <Button icon={ListPlus} loading={creating} disabled={!newName.trim()} onClick={createList}>
                Create
              </Button>
            </div>
          </Field>
        )}
        {!lists.length && !adding && (
          <p className="mk-muted" style={{ margin: 0 }}>
            <X aria-hidden="true" style={{ width: 14, height: 14, verticalAlign: "-2px" }} /> There are no static lists yet.
          </p>
        )}
      </div>
    </Modal>
  );
}
