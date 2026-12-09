"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Monitor, Smartphone } from "lucide-react";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  Notice,
  PageHeader,
  SearchInput,
  Skeleton,
  ListViews,
  DataTable,
  formatRelative,
  toast,
  useApi,
} from "@/components/admin/marketing/ui";
import EmailPreviewFrame from "@/components/admin/marketing/builder/EmailPreviewFrame";
import "@/components/admin/marketing/builder/builder.css";
import "./templates.css";

// Thumbnails: each card asks the render API for its HTML once it scrolls into view (3 at a time).
const htmlCache = new Map();
const queue = [];
let running = 0;
function pump(api) {
  while (running < 3 && queue.length) {
    const job = queue.shift();
    running += 1;
    api("/api/admin/marketing/render", {
      method: "POST",
      body: { blocks: job.t.blocks, design: job.t.design, subject: job.t.subject, preheader: job.t.preheader, preview: true },
    })
      .then((d) => job.resolve(d.html || ""))
      .catch(() => {
        // Not cached: the next look at this template tries again.
        htmlCache.delete(job.key);
        job.resolve("");
      })
      .finally(() => {
        running -= 1;
        pump(api);
      });
  }
}
/** The template's preview HTML, or "" when it could not be rendered. */
function renderThumb(api, t) {
  const key = `${t.id}:${t.updatedAt}`;
  if (!htmlCache.has(key)) {
    htmlCache.set(
      key,
      new Promise((resolve) => {
        queue.push({ t, key, resolve });
        pump(api);
      })
    );
  }
  return htmlCache.get(key);
}

function Thumb({ t, height = 300 }) {
  const api = useApi();
  const ref = useRef(null);
  const [html, setHtml] = useState(null); // null while loading, "" when the preview failed
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    let cancelled = false;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          renderThumb(api, t).then((h) => {
            if (!cancelled) setHtml(h);
          });
        }
      },
      { rootMargin: "200px" }
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, [api, t]);
  return (
    <div ref={ref} className="tpl-thumb" style={{ height }}>
      {html ? (
        <EmailPreviewFrame html={html} frameWidth={680} height={height} title={`${t.name} preview`} />
      ) : html === "" ? (
        <span className="tpl-thumb-empty">No preview</span>
      ) : (
        <Skeleton height={height} radius={0} />
      )}
    </div>
  );
}

export default function TemplatesPage() {
  const api = useApi();
  const router = useRouter();
  const [tab, setTab] = useState("mine");
  const [q, setQ] = useState("");
  const [state, setState] = useState({ loading: true, error: "", templates: [], counts: { mine: 0, starters: 0 } });
  const [busyId, setBusyId] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState("");
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [previewing, setPreviewing] = useState(null);
  const [previewHtml, setPreviewHtml] = useState(null); // null while loading, "" when it failed
  const [previewDevice, setPreviewDevice] = useState("desktop");
  const [creating, setCreating] = useState(false);
  const firstLoad = useRef(true);

  const load = useCallback(async () => {
    try {
      const d = await api("/api/admin/marketing/templates");
      setState({ loading: false, error: "", templates: d.templates || [], counts: d.counts || { mine: 0, starters: 0 } });
      if (firstLoad.current) {
        firstLoad.current = false;
        if (!(d.counts?.mine > 0)) setTab("starters");
      }
    } catch (e) {
      setState((s) => ({ ...s, loading: false, error: e.message }));
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return state.templates
      .filter((t) => (tab === "starters" ? t.isStarter : !t.isStarter))
      .filter((t) => !needle || [t.name, t.subject, t.description].some((s) => String(s || "").toLowerCase().includes(needle)));
  }, [state.templates, tab, q]);

  const copyTemplate = async (t) => {
    setBusyId(t.id);
    try {
      const d = await api(`/api/admin/marketing/templates/${t.id}/duplicate`, { method: "POST", body: {} });
      toast.success(t.isStarter ? `“${t.name}” copied to your templates` : "Template duplicated");
      if (t.isStarter) router.push(`/admin/marketing/templates/${d.template.id}`);
      else {
        await load();
        setTab("mine");
      }
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusyId(null);
    }
  };

  const createBlank = async () => {
    setCreating(true);
    try {
      const d = await api("/api/admin/marketing/templates", { method: "POST", body: { name: "Untitled template" } });
      router.push(`/admin/marketing/templates/${d.template.id}`);
    } catch (e) {
      toast.error(e.message);
      setCreating(false);
    }
  };

  const submitRename = async (e) => {
    e?.preventDefault();
    const name = renameValue.trim();
    if (!name) {
      setRenameError("Give the template a name.");
      return;
    }
    try {
      await api(`/api/admin/marketing/templates/${renaming.id}`, { method: "PATCH", body: { name } });
      toast.success("Template renamed");
      setRenaming(null);
      load();
    } catch (err) {
      setRenameError(err.message);
    }
  };

  const confirmDelete = async () => {
    setDeleteBusy(true);
    try {
      await api(`/api/admin/marketing/templates/${deleting.id}`, { method: "DELETE" });
      toast.success(`“${deleting.name}” deleted`);
      setDeleting(null);
      load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setDeleteBusy(false);
    }
  };

  // The latest preview asked for wins (a slow render must not replace a newer one).
  const previewFor = useRef(null);
  const openPreview = async (t) => {
    previewFor.current = t.id;
    setPreviewing(t);
    setPreviewHtml(null);
    const html = await renderThumb(api, t);
    if (previewFor.current === t.id) setPreviewHtml(html);
  };

  const columns = [
    {
      key: "name",
      label: "Name",
      render: (t) => (
        <span className="mk-cell-stack">
          {t.isStarter ? (
            <button type="button" className="tpl-name-btn" onClick={() => openPreview(t)}>
              {t.name}
            </button>
          ) : (
            <Link href={`/admin/marketing/templates/${t.id}`} className="mk-row-title">
              {t.name}
            </Link>
          )}
          <span className="mk-hint">{t.isStarter ? t.description : t.subject || "No subject yet"}</span>
        </span>
      ),
    },
    {
      key: "thumb",
      label: "Preview",
      hideOnMobile: true,
      width: 112,
      render: (t) => (
        <button
          type="button"
          className="tpl-thumb-btn tpl-thumb-btn--row"
          onClick={() => (t.isStarter ? openPreview(t) : router.push(`/admin/marketing/templates/${t.id}`))}
          aria-label={t.isStarter ? `Preview ${t.name}` : `Edit ${t.name}`}
        >
          <Thumb t={t} height={120} />
        </button>
      ),
    },
    {
      key: "updated",
      label: tab === "starters" ? "Type" : "Last edited",
      render: (t) => (t.isStarter ? "Starter" : formatRelative(t.updatedAt)),
    },
  ];

  const rowActions = (t) =>
    t.isStarter
      ? [
          { key: "use", label: busyId === t.id ? "Copying…" : "Use template", disabled: busyId === t.id, onClick: () => copyTemplate(t) },
          { key: "preview", label: "Preview", onClick: () => openPreview(t) },
        ]
      : [
          { key: "edit", label: "Edit", href: `/admin/marketing/templates/${t.id}` },
          { key: "dup", label: "Duplicate", disabled: busyId === t.id, onClick: () => copyTemplate(t) },
          {
            key: "rename",
            label: "Rename",
            onClick: () => {
              setRenaming(t);
              setRenameValue(t.name);
              setRenameError("");
            },
          },
          { key: "delete", label: "Delete permanently", tone: "danger", onClick: () => setDeleting(t) },
        ];

  return (
    <div className="mk-page">
      <PageHeader
        title="Email Templates"
        breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Templates" }]}
        actions={
          <Button onClick={createBlank} loading={creating}>
            Add New Template
          </Button>
        }
      />

      {state.error && (
        <Notice tone="danger" title="Templates could not be loaded." action={<Button size="sm" onClick={load}>Retry</Button>}>
          {state.error}
        </Notice>
      )}

      <div className="tpl-list">
        <ListViews
          ariaLabel="Template groups"
          views={[
            { id: "mine", label: "My templates", count: state.counts.mine },
            { id: "starters", label: "Starters", count: state.counts.starters },
          ]}
          value={tab}
          onChange={setTab}
          search={<SearchInput value={q} onChange={setQ} placeholder="" ariaLabel="Search templates" buttonLabel="Search Templates" />}
        />
        <DataTable
          caption="Templates"
          columns={columns}
          rows={visible}
          rowKey="id"
          loading={state.loading}
          skeletonRows={4}
          rowActions={rowActions}
          empty={
            <EmptyState
              compact
              title={q ? "No templates found." : tab === "mine" ? "No templates of your own yet." : "No starters found."}
              body={q ? `Nothing matches “${q}”.` : tab === "mine" ? "Copy a starter (welcome, new arrivals, care guide and more) or add a blank template." : undefined}
              action={
                q ? (
                  <Button size="sm" onClick={() => setQ("")}>
                    Clear search
                  </Button>
                ) : tab === "mine" ? (
                  <Button size="sm" onClick={() => setTab("starters")}>
                    Browse starters
                  </Button>
                ) : null
              }
            />
          }
        />
      </div>

      <Modal
        open={Boolean(renaming)}
        onClose={() => setRenaming(null)}
        title="Rename template"
        size="sm"
        footer={
          <>
            <Button onClick={() => setRenaming(null)}>Cancel</Button>
            <Button variant="primary" onClick={submitRename}>
              Save name
            </Button>
          </>
        }
      >
        <form onSubmit={submitRename}>
          <Field label="Name" error={renameError} required>
            <input
              className="mk-input"
              value={renameValue}
              maxLength={120}
              data-autofocus
              onChange={(e) => {
                setRenameValue(e.target.value);
                setRenameError("");
              }}
            />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete this template?"
        body={deleting ? `“${deleting.name}” will be deleted for good. Campaigns already sent with it are not affected.` : ""}
        confirmLabel="Delete template"
        tone="danger"
        busy={deleteBusy}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />

      <Modal
        open={Boolean(previewing)}
        onClose={() => {
          previewFor.current = null;
          setPreviewing(null);
        }}
        title={previewing ? previewing.name : ""}
        size="xl"
        footer={
          <>
            <div className="eb eb-seg" role="group" aria-label="Preview size" style={{ marginRight: "auto" }}>
              <button type="button" className="eb-seg-btn" aria-pressed={previewDevice === "desktop"} onClick={() => setPreviewDevice("desktop")}>
                <Monitor aria-hidden="true" /> Desktop
              </button>
              <button type="button" className="eb-seg-btn" aria-pressed={previewDevice === "mobile"} onClick={() => setPreviewDevice("mobile")}>
                <Smartphone aria-hidden="true" /> Mobile
              </button>
            </div>
            <Button
              onClick={() => {
                previewFor.current = null;
                setPreviewing(null);
              }}
            >
              Close
            </Button>
            {previewing && (
              <Button variant="primary" loading={busyId === previewing.id} onClick={() => copyTemplate(previewing)}>
                Use template
              </Button>
            )}
          </>
        }
      >
        {previewing && (
          <div className="tpl-preview">
            <p className="tpl-preview-meta">
              <strong>Subject:</strong> {previewing.subject}
              <br />
              <strong>Preview text:</strong> {previewing.preheader}
            </p>
            <div className="tpl-preview-frame" style={{ maxWidth: previewDevice === "mobile" ? 375 : 680 }}>
              {previewHtml ? (
                <EmailPreviewFrame key={previewDevice} html={previewHtml} frameWidth={previewDevice === "mobile" ? 375 : 680} autoHeight title={`${previewing.name} preview`} />
              ) : previewHtml === "" ? (
                <Notice tone="danger" title="The preview could not be loaded." action={<Button size="sm" onClick={() => openPreview(previewing)}>Retry</Button>}>
                  Check your connection and try again.
                </Notice>
              ) : (
                <Skeleton height={480} />
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
