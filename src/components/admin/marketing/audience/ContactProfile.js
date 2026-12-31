"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  CircleAlert,
  Copy,
  FileText,
  List as ListIcon,
  Mail,
  MailCheck,
  MailOpen,
  MailX,
  MousePointerClick,
  Pencil,
  Plus,
  Send,
  ShieldCheck,
  ShoppingBag,
  StickyNote,
  Tag,
  Trash2,
  Upload,
  UserMinus,
  UserPlus,
  UserRound,
  Circle,
} from "lucide-react";
import {
  Button,
  Card,
  CategoryBadge,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  Notice,
  PageHeader,
  RelativeTime,
  Skeleton,
  StatCard,
  StatusBadge,
  api,
  formatDate,
  formatDateTime,
  formatNumber,
  readableSubject,
  toast,
} from "@/components/admin/marketing/ui";
import { SOURCES } from "@/lib/marketing/sources";
import EmailComposer from "./EmailComposer";
import { ATTEST_LABEL_ONE } from "./constants";
import { Avatar, TagInput, displayName, money, usePerms } from "./shared";
import { useStoreCurrency } from "@/lib/useStoreCurrency";

const CONSENT_METHOD_LABELS = {
  newsletter_form: "Newsletter sign-up form",
  checkout_checkbox: "Opt-in checkbox at checkout",
  signup_checkbox: "Opt-in checkbox at account sign-up",
  import: "CSV import (consent confirmed by an admin)",
  manual: "Added by an admin (consent confirmed)",
  preferences: "Email preferences page",
};

const KIND_LABELS = { campaign: "Campaign", automation: "Automation", transactional: "Transactional", test: "Test", direct: "Direct email", cart_reminder: "Cart reminder" };

function sourceName(type) {
  return SOURCES[type]?.label || type || "unknown source";
}

/** Timeline entry: icon, tone, title, detail. */
function describe(a, currency) {
  const d = a.data || {};
  switch (a.type) {
    case "created":
      return { icon: UserPlus, tone: "info", title: d.via === "import" ? "Contact created by a CSV import" : d.via === "unsubscribe" ? "Contact created when unsubscribing" : `Contact created${d.source ? ` from ${sourceName(d.source)}` : ""}` };
    case "source_added":
      return { icon: Plus, tone: "info", title: `Added to ${sourceName(d.type)}`, detail: d.label };
    case "form_submitted":
      return { icon: FileText, tone: "info", title: `Submitted a form: ${sourceName(d.type)}`, detail: d.label };
    case "subscribed":
      return { icon: MailCheck, tone: "success", title: "Subscribed to marketing email", detail: CONSENT_METHOD_LABELS[d.method] || d.method };
    case "resubscribed":
      return { icon: MailCheck, tone: "success", title: "Resubscribed", detail: CONSENT_METHOD_LABELS[d.method] || d.method };
    case "unsubscribed":
      return { icon: UserMinus, tone: "warning", title: "Unsubscribed", detail: d.reason };
    case "bounced":
      return { icon: MailX, tone: "danger", title: "Email bounced", detail: d.reason };
    case "complained":
      return { icon: CircleAlert, tone: "danger", title: "Marked an email as spam", detail: d.reason };
    case "email_sent":
      return { icon: Send, tone: "info", title: `Email sent${d.subject ? `: ${readableSubject(d.subject)}` : ""}`, detail: d.campaignName || d.automationName || (d.kind ? KIND_LABELS[d.kind] : "") };
    case "email_opened":
      return { icon: MailOpen, tone: "success", title: `Opened${d.subject ? `: ${readableSubject(d.subject)}` : " an email"}` };
    case "email_clicked":
      return { icon: MousePointerClick, tone: "success", title: `Clicked a link${d.subject ? ` in ${readableSubject(d.subject)}` : ""}`, detail: d.url };
    case "email_failed":
      return { icon: MailX, tone: "danger", title: `Email failed${d.subject ? `: ${readableSubject(d.subject)}` : ""}`, detail: d.error };
    case "tag_added":
      return { icon: Tag, tone: "neutral", title: `Tag added: ${d.tag}` };
    case "tag_removed":
      return { icon: Tag, tone: "neutral", title: `Tag removed: ${d.tag}` };
    case "list_added":
      return { icon: ListIcon, tone: "neutral", title: `Added to list ${d.name ? `“${d.name}”` : ""}` };
    case "list_removed":
      return { icon: ListIcon, tone: "neutral", title: `Removed from list ${d.name ? `“${d.name}”` : ""}` };
    case "order_placed":
      return { icon: ShoppingBag, tone: "success", title: `${d.isFirstOrder ? "Placed their first order" : "Placed an order"}${d.total ? ` · ${money(d.total, currency)}` : ""}` };
    case "imported":
      return { icon: Upload, tone: "info", title: `Imported${d.file ? ` from ${d.file}` : " from CSV"}`, detail: [d.category && sourceName(d.category), d.list && `list ${d.list}`, d.tags?.length && `tags ${d.tags.join(", ")}`].filter(Boolean).join(" · ") };
    case "note":
      return { icon: StickyNote, tone: "neutral", title: "Note updated", detail: d.text };
    default:
      return { icon: Circle, tone: "neutral", title: String(a.type || "Activity").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) };
  }
}

function Timeline({ items, currency }) {
  return (
    <ol className="mka-timeline">
      {items.map((a) => {
        const t = describe(a, currency);
        const Icon = t.icon;
        return (
          <li key={a._id} className="mka-tl-item">
            <span className={`mka-tl-icon${t.tone !== "neutral" ? ` mka-tl-icon--${t.tone}` : ""}`} aria-hidden="true">
              <Icon />
            </span>
            <div className="mka-tl-body">
              <span className="mka-tl-title">{t.title}</span>
              {t.detail && <span className="mka-tl-detail">{t.detail}</span>}
              <span className="mka-tl-meta">
                <RelativeTime date={a.at} /> · {formatDateTime(a.at)}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function MessageList({ messages }) {
  return (
    <ul className="mka-mail">
      {messages.map((m) => {
        const source = m.kind === "campaign" ? m.campaignName || "Campaign" : m.kind === "automation" ? m.automationName || "Automation" : m.label || KIND_LABELS[m.kind] || m.kind;
        return (
          <li key={m._id} className="mka-mail-item">
            <span className="mka-tl-icon mka-tl-icon--info" aria-hidden="true">
              <Mail />
            </span>
            <div className="mka-mail-main">
              <Link href={`/admin/marketing/messages?id=${m._id}`} className="mk-link">
                <span className="mka-mail-subject">{readableSubject(m.subject) || "(no subject)"}</span>
              </Link>
              <div className="mka-mail-meta">
                <span className="mka-mail-metaitem">{KIND_LABELS[m.kind] || m.kind}{source && source !== KIND_LABELS[m.kind] ? ` · ${source}` : ""}</span>
                <span className="mka-mail-metaitem">{formatDateTime(m.sentAt || m.createdAt)}</span>
                {m.openCount > 0 && (
                  <span className="mka-mail-metaitem">
                    <MailOpen aria-hidden="true" /> {formatNumber(m.openCount)} open{m.openCount === 1 ? "" : "s"}
                  </span>
                )}
                {m.clickCount > 0 && (
                  <span className="mka-mail-metaitem">
                    <MousePointerClick aria-hidden="true" /> {formatNumber(m.clickCount)} click{m.clickCount === 1 ? "" : "s"}
                  </span>
                )}
                {m.skipReason && <span className="mka-mail-metaitem">Skipped: {m.skipReason.replace(/_/g, " ")}</span>}
              </div>
            </div>
            <div className="mka-mail-side">
              <StatusBadge status={m.status} />
              {m.sandbox && <StatusBadge status="sandbox" />}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function ProfileSkeleton() {
  return (
    <div className="mk-page" aria-busy="true">
      <Skeleton width={200} height={14} />
      <div className="mk-card" style={{ padding: 20, display: "flex", gap: 14, alignItems: "center" }}>
        <Skeleton width={56} height={56} radius={999} />
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
          <Skeleton width="40%" height={20} />
          <Skeleton width="30%" height={12} />
        </div>
      </div>
      <div className="mk-grid mk-grid--kpis">
        {Array.from({ length: 6 }, (_, i) => (
          <StatCard key={i} label=" " loading />
        ))}
      </div>
      <div className="mk-grid mk-grid--main-side">
        <Skeleton height={320} radius={10} />
        <Skeleton height={320} radius={10} />
      </div>
    </div>
  );
}

export default function ContactProfile({ id }) {
  const router = useRouter();
  const storeCurrency = useStoreCurrency();
  const perms = usePerms();
  const [nonce, setNonce] = useState(0);
  const [res, setRes] = useState({ key: null, data: null, error: null, status: 0 });
  const [older, setOlder] = useState({ items: [], more: null, loading: false });
  const [dialog, setDialog] = useState(null); // email | unsubscribe | subscribe | delete
  const [busy, setBusy] = useState(false);
  const [attest, setAttest] = useState(false);
  const [lists, setLists] = useState([]);
  const [knownTags, setKnownTags] = useState([]);
  const key = `${id}#${nonce}`;

  useEffect(() => {
    const ctrl = new AbortController();
    api(`/api/admin/marketing/contacts/${id}`, { signal: ctrl.signal })
      .then((data) => setRes({ key, data, error: null, status: 200 }))
      .catch((err) => err?.name !== "AbortError" && setRes((r) => ({ key, data: r.data, error: err.message, status: err.status || 0 })));
    return () => ctrl.abort();
  }, [id, key]);

  useEffect(() => {
    let off = false;
    Promise.all([api("/api/admin/marketing/lists", { query: { type: "static", counts: 0 } }), api("/api/admin/marketing/contacts", { query: { withTags: 1, pageSize: 5 } })])
      .then(([l, c]) => {
        if (off) return;
        setLists(l?.lists || []);
        setKnownTags((c?.tags || []).map((t) => t.tag));
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, []);

  const reload = useCallback(() => {
    setNonce((n) => n + 1);
    setOlder({ items: [], more: null, loading: false });
  }, []);
  const data = res.data;
  const contact = data?.contact;

  const patch = async (body, okMessage) => {
    setBusy(true);
    try {
      const r = await api(`/api/admin/marketing/contacts/${id}`, { method: "PATCH", body });
      setRes((s) => ({ ...s, data: { ...s.data, ...r } }));
      setOlder({ items: [], more: null, loading: false });
      if (okMessage) toast.success(okMessage);
      return true;
    } catch (err) {
      toast.error(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const loadOlder = async () => {
    const all = [...(data?.activities || []), ...older.items];
    const last = all[all.length - 1];
    if (!last) return;
    setOlder((o) => ({ ...o, loading: true }));
    try {
      const r = await api(`/api/admin/marketing/contacts/${id}`, { query: { before: last.at } });
      setOlder((o) => ({ items: [...o.items, ...(r.activities || [])], more: r.moreActivities, loading: false }));
    } catch (err) {
      toast.error(err.message);
      setOlder((o) => ({ ...o, loading: false }));
    }
  };

  const erase = async () => {
    setBusy(true);
    try {
      await api(`/api/admin/marketing/contacts/${id}`, { method: "DELETE" });
      toast.success("Contact erased.");
      router.push("/admin/marketing/contacts");
    } catch (err) {
      toast.error(err.message);
      setBusy(false);
    }
  };

  if (!data && !res.error) return <ProfileSkeleton />;
  if (!data && res.error) {
    return (
      <div className="mk-page">
        <PageHeader title="Contact" breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Contacts", href: "/admin/marketing/contacts" }, { label: "Contact" }]} />
        <div className="mk-card">
          <EmptyState
            icon={UserRound}
            title={res.status === 404 ? "Contact not found" : "The contact could not be loaded"}
            body={res.status === 404 ? "It may have been deleted (erased) or the link is wrong." : res.error}
            action={
              <div className="mk-row" style={{ justifyContent: "center" }}>
                <Button icon={ArrowLeft} href="/admin/marketing/contacts">
                  All contacts
                </Button>
                {res.status !== 404 && (
                  <Button variant="primary" onClick={reload}>
                    Retry
                  </Button>
                )}
              </div>
            }
          />
        </div>
      </div>
    );
  }

  const name = displayName(contact);
  const suppressed = ["unsubscribed", "bounced", "complained"].includes(contact.status);
  const activities = [...(data.activities || []), ...older.items];
  const moreActivities = older.more === null ? data.moreActivities : older.more;
  const s = contact.stats || {};

  return (
    <div className="mk-page">
      <PageHeader
        breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Contacts", href: "/admin/marketing/contacts" }, { label: name || contact.email }]}
        title={
          <span className="mka-title-id">
            <Avatar contact={contact} size="lg" />
            <span className="mka-title-text">{name || contact.email}</span>
          </span>
        }
        description={
          <span className="mka-profile-sub">
            <span className="mka-profile-email">
              <Mail aria-hidden="true" style={{ width: 14, height: 14, flex: "none" }} />
              <span className="mka-profile-email-text">{contact.email}</span>
              <CopyButton text={contact.email} />
            </span>
            <span className="mka-profile-meta">
              <StatusBadge status={contact.status} />
              {(contact.categories || []).map((t) => (
                <CategoryBadge key={t} type={t} />
              ))}
              {contact.customerId && (
                <Link className="mk-link mk-small-link" href={`/admin/customers/${contact.customerId}`}>
                  <UserRound aria-hidden="true" /> Customer account
                </Link>
              )}
            </span>
          </span>
        }
        actions={
          <>
            {perms.canPublish && !suppressed && (
              <Button variant="primary" icon={Send} onClick={() => setDialog("email")}>
                Send email
              </Button>
            )}
            {perms.canEdit && contact.status === "not_subscribed" && (
              <Button
                icon={MailCheck}
                onClick={() => {
                  setAttest(false);
                  setDialog("subscribe");
                }}
              >
                Mark as subscribed
              </Button>
            )}
            {perms.canEdit && (contact.status === "subscribed" || contact.status === "not_subscribed") && (
              <Button icon={UserMinus} onClick={() => setDialog("unsubscribe")}>
                Unsubscribe
              </Button>
            )}
            {perms.canDelete && (
              <Button variant="ghost" icon={Trash2} onClick={() => setDialog("delete")}>
                Delete
              </Button>
            )}
          </>
        }
      />

      <div className="mk-grid mk-grid--kpis">
        <StatCard label="Orders" value={formatNumber(s.orders || 0)} hint={s.lastOrderAt ? `Last ${formatDate(s.lastOrderAt)}` : "No orders yet"} />
        <StatCard label="Total spent" value={money(s.spent || 0, storeCurrency)} hint={s.firstOrderAt ? `Since ${formatDate(s.firstOrderAt)}` : undefined} />
        <StatCard label="Emails sent" value={formatNumber(s.emailsSent || 0)} hint={s.lastEmailedAt ? `Last ${formatDate(s.lastEmailedAt)}` : undefined} />
        <StatCard label="Opens" value={formatNumber(s.opens || 0)} hint={s.lastOpenAt ? `Last ${formatDate(s.lastOpenAt)}` : undefined} />
        <StatCard label="Clicks" value={formatNumber(s.clicks || 0)} hint={s.lastClickAt ? `Last ${formatDate(s.lastClickAt)}` : undefined} />
        <StatCard label="Last activity" value={<RelativeTime date={contact.lastActivityAt} />} hint={`Added ${formatDate(contact.createdAt)}`} />
      </div>

      <div className="mk-grid mk-grid--main-side">
        <div className="mk-stack">
          <Card title="Emails" actions={<span className="mk-muted">{formatNumber(data.messages.length)}{data.messages.length >= 50 ? "+" : ""}</span>} padded={false}>
            {data.messages.length ? (
              <MessageList messages={data.messages} />
            ) : (
              <EmptyState
                compact
                icon={Mail}
                title="No emails yet"
                body={suppressed ? "This contact can't be emailed." : "Emails sent to this person (campaigns, automations, order emails and direct emails) show up here."}
                action={perms.canPublish && !suppressed ? <Button size="sm" icon={Send} onClick={() => setDialog("email")}>Send email</Button> : null}
              />
            )}
          </Card>

          <Card title="Activity">
            {activities.length ? (
              <>
                <Timeline items={activities} currency={storeCurrency} />
                {moreActivities && (
                  <div style={{ marginTop: 14 }}>
                    <Button size="sm" loading={older.loading} onClick={loadOlder}>
                      Load older activity
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <EmptyState compact icon={Circle} title="No activity yet" />
            )}
          </Card>
        </div>

        <div className="mk-stack">
          <ConsentCard contact={contact} />
          <TagsListsCard key={`tl-${contact.updatedAt}`} contact={contact} lists={lists} knownTags={knownTags} canEdit={perms.canEdit} busy={busy} onSave={(body) => patch(body, "Saved.")} />
          <DetailsCard key={`d-${contact.updatedAt}`} contact={contact} canEdit={perms.canEdit} busy={busy} onSave={(body) => patch(body, "Details saved.")} />
          <NotesCard key={`n-${contact.updatedAt}`} contact={contact} canEdit={perms.canEdit} busy={busy} onSave={(body) => patch(body, "Notes saved.")} />
        </div>
      </div>

      <EmailComposer
        open={dialog === "email"}
        onClose={() => setDialog(null)}
        contact={contact}
        delivery={data.delivery}
        onSent={() => {
          setDialog(null);
          reload();
        }}
      />
      <ConfirmDialog
        open={dialog === "unsubscribe"}
        tone="danger"
        title="Unsubscribe this contact?"
        body={`${contact.email} will stop getting marketing email right away. Only they can opt back in, from the email preferences page or a sign-up form.`}
        confirmLabel="Unsubscribe"
        busy={busy}
        onCancel={() => setDialog(null)}
        onConfirm={async () => {
          if (await patch({ action: "unsubscribe" }, "Contact unsubscribed.")) setDialog(null);
        }}
      />
      <Modal
        open={dialog === "subscribe"}
        onClose={busy ? undefined : () => setDialog(null)}
        title="Mark as subscribed"
        size="sm"
        footer={
          <>
            <Button onClick={() => setDialog(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={!attest}
              onClick={async () => {
                if (await patch({ action: "subscribe", attest: true }, "Contact subscribed.")) setDialog(null);
              }}
            >
              Subscribe
            </Button>
          </>
        }
      >
        <div className="mka-form">
          <p style={{ margin: 0 }}>Only do this when the person asked to get your marketing email. Your confirmation is saved as their consent record.</p>
          <div className="mka-attest">
            <input id="sub-attest" type="checkbox" className="mk-check" checked={attest} onChange={(e) => setAttest(e.target.checked)} />
            <label htmlFor="sub-attest" className="mka-attest-label">
              {ATTEST_LABEL_ONE}
            </label>
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        open={dialog === "delete"}
        tone="danger"
        title="Erase this contact?"
        body="Their name, phone, categories, tags, notes, activity and email history are deleted for good (GDPR erase). An anonymous record stays so the address can't be imported or added as subscribed again. Orders and the customer account are not touched."
        confirmLabel="Erase contact"
        requireText="DELETE"
        busy={busy}
        onCancel={() => setDialog(null)}
        onConfirm={erase}
      />
    </div>
  );
}

function CopyButton({ text }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="mka-copy"
      aria-label={done ? "Copied" : "Copy email address"}
      title={done ? "Copied" : "Copy"}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          toast.error("Copy failed.");
        }
      }}
    >
      {done ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
    </button>
  );
}

function ConsentCard({ contact }) {
  const c = contact.consent || {};
  const suppressed = ["unsubscribed", "bounced", "complained"].includes(contact.status);
  return (
    <Card title={<span className="mk-row" style={{ gap: 6 }}><ShieldCheck aria-hidden="true" style={{ width: 16, height: 16 }} /> Consent</span>}>
      <dl className="mk-dl">
        <dt>Marketing</dt>
        <dd>{c.marketing ? "Opted in" : "No opt-in on file"}</dd>
        {c.method && (
          <>
            <dt>How</dt>
            <dd>{CONSENT_METHOD_LABELS[c.method] || c.method}</dd>
          </>
        )}
        {c.text && (
          <>
            <dt>Wording</dt>
            <dd>“{c.text}”</dd>
          </>
        )}
        {c.at && (
          <>
            <dt>When</dt>
            <dd>{formatDateTime(c.at)}</dd>
          </>
        )}
        {c.ip && (
          <>
            <dt>IP address</dt>
            <dd>{c.ip}</dd>
          </>
        )}
        {contact.unsubscribedAt && (
          <>
            <dt>Unsubscribed</dt>
            <dd>
              {formatDateTime(contact.unsubscribedAt)}
              {contact.unsubscribeReason ? ` · ${contact.unsubscribeReason}` : ""}
            </dd>
          </>
        )}
        {contact.bouncedAt && (
          <>
            <dt>Bounced</dt>
            <dd>{formatDateTime(contact.bouncedAt)}</dd>
          </>
        )}
      </dl>
      {suppressed && (
        <div style={{ marginTop: 12 }}>
          <Notice tone="info">
            {contact.status === "unsubscribed"
              ? "Only the person can opt back in, from the email preferences page or a sign-up form."
              : contact.status === "bounced"
                ? "Their address bounced, so no email is sent to it. If it was a mistake they can sign up again themselves."
                : "They reported an email as spam, so they never get marketing email again."}
          </Notice>
        </div>
      )}
    </Card>
  );
}

function TagsListsCard({ contact, lists, knownTags, canEdit, busy, onSave }) {
  const [tags, setTags] = useState(contact.tags || []);
  const [listIds, setListIds] = useState((contact.lists || []).map((l) => l._id));
  const dirty = useMemo(
    () => JSON.stringify([...tags].sort()) !== JSON.stringify([...(contact.tags || [])].sort()) || JSON.stringify([...listIds].sort()) !== JSON.stringify((contact.lists || []).map((l) => l._id).sort()),
    [tags, listIds, contact]
  );
  const allLists = useMemo(() => {
    const byId = new Map(lists.map((l) => [l._id, l]));
    for (const l of contact.lists || []) if (!byId.has(l._id) && l.type !== "segment") byId.set(l._id, l);
    return [...byId.values()];
  }, [lists, contact.lists]);
  return (
    <Card title="Tags & lists">
      <div className="mka-form">
        <Field label="Tags">
          {canEdit ? (
            <TagInput id="profile-tags" value={tags} onChange={setTags} suggestions={knownTags} />
          ) : (
            <div className="mka-badges">{tags.length ? tags.map((t) => <span key={t} className="mka-tag mka-tag--static">{t}</span>) : <span className="mk-muted">No tags</span>}</div>
          )}
        </Field>
        <div className="mk-field">
          <span className="mk-label">Static lists</span>
          {allLists.length ? (
            <div className="mka-checklist">
              {allLists.map((l) => (
                <label key={l._id} className="mka-checkrow">
                  <input
                    type="checkbox"
                    className="mk-check"
                    disabled={!canEdit}
                    checked={listIds.includes(l._id)}
                    onChange={(e) => setListIds(e.target.checked ? [...listIds, l._id] : listIds.filter((x) => x !== l._id))}
                  />
                  <span className="mka-color" style={{ background: l.color }} aria-hidden="true" />
                  {l.name}
                </label>
              ))}
            </div>
          ) : (
            <p className="mk-muted" style={{ margin: 0 }}>
              No lists yet. <Link className="mk-link" href="/admin/marketing/lists">Create one</Link>
            </p>
          )}
        </div>
        {canEdit && dirty && (
          <div className="mk-row">
            <Button variant="primary" size="sm" loading={busy} onClick={() => onSave({ tags, lists: listIds })}>
              Save changes
            </Button>
            <Button size="sm" disabled={busy} onClick={() => { setTags(contact.tags || []); setListIds((contact.lists || []).map((l) => l._id)); }}>
              Discard
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}

function DetailsCard({ contact, canEdit, busy, onSave }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ firstName: contact.firstName || "", lastName: contact.lastName || "", phone: contact.phone || "" });
  const sources = [...(contact.sources || [])].sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
  return (
    <Card
      title="Details"
      actions={canEdit && !editing ? <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditing(true)}>Edit</Button> : null}
    >
      {editing ? (
        <form
          className="mka-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await onSave(form)) setEditing(false);
          }}
        >
          <Field label="First name">
            <input className="mk-input" value={form.firstName} maxLength={100} onChange={(e) => setForm({ ...form, firstName: e.target.value })} data-autofocus />
          </Field>
          <Field label="Last name">
            <input className="mk-input" value={form.lastName} maxLength={100} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
          </Field>
          <Field label="Phone">
            <input className="mk-input" type="tel" value={form.phone} maxLength={50} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
          <div className="mk-row">
            <Button type="submit" variant="primary" size="sm" loading={busy}>
              Save
            </Button>
            <Button size="sm" disabled={busy} onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <dl className="mk-dl">
          <dt>Name</dt>
          <dd>{displayName(contact) || <span className="mk-muted">Not given</span>}</dd>
          <dt>Phone</dt>
          <dd>{contact.phone || <span className="mk-muted">Not given</span>}</dd>
          <dt>Added</dt>
          <dd>{formatDateTime(contact.createdAt)}</dd>
          <dt>Sources</dt>
          <dd>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
              {sources.map((src, i) => (
                <li key={`${src.type}-${i}`} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span>
                    <CategoryBadge type={src.type} />
                  </span>
                  <span className="mka-tl-meta">
                    {src.label ? `${src.label} · ` : ""}
                    {formatDate(src.at)}
                  </span>
                </li>
              ))}
              {!sources.length && <li className="mk-muted">None</li>}
            </ul>
          </dd>
        </dl>
      )}
    </Card>
  );
}

function NotesCard({ contact, canEdit, busy, onSave }) {
  const [notes, setNotes] = useState(contact.notes || "");
  const dirty = notes !== (contact.notes || "");
  return (
    <Card title="Notes">
      {canEdit ? (
        <div className="mka-form">
          <textarea className="mk-textarea" rows={4} maxLength={5000} value={notes} placeholder="Anything your team should know (only visible in the admin)." aria-label="Notes" onChange={(e) => setNotes(e.target.value)} />
          {dirty && (
            <div className="mk-row">
              <Button variant="primary" size="sm" loading={busy} onClick={() => onSave({ notes })}>
                Save notes
              </Button>
              <Button size="sm" disabled={busy} onClick={() => setNotes(contact.notes || "")}>
                Discard
              </Button>
            </div>
          )}
        </div>
      ) : (
        <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{contact.notes || <span className="mk-muted">No notes.</span>}</p>
      )}
    </Card>
  );
}
