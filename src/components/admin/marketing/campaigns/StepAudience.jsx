"use client";

// Wizard step 2: who receives the campaign. Categories / lists / segments / tags (a contact matching
// any of them is included once), exclusions, consent mode, and a live recipient count + sample.
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Ban, CircleAlert, LoaderCircle, ShieldCheck, UserRoundX, Users } from "lucide-react";
import {
  Card, EmptyState, Notice, Skeleton, StatusBadge, formatNumber, useApi,
} from "@/components/admin/marketing/ui";
import { normalizeAudience } from "./utils";

function ChoiceCard({ type = "checkbox", name, checked, onChange, title, count, description, dot, disabled }) {
  return (
    <label className="mkc-choice">
      <input type={type} name={name} checked={checked} onChange={onChange} disabled={disabled} />
      <span className="mkc-choice-main">
        <span className="mkc-choice-title">
          <span className="mkc-choice-name">{dot && <span className="mkc-choice-dot" style={{ background: dot }} aria-hidden="true" />}{title}</span>
          {count !== undefined && count !== null && <span className="mkc-choice-count">{formatNumber(count)}</span>}
        </span>
        {description && <span className="mkc-choice-desc">{description}</span>}
      </span>
    </label>
  );
}

function Chip({ pressed, onClick, children, count, exclude, disabled }) {
  return (
    <button type="button" className="mkc-chip" aria-pressed={pressed} data-exclude={exclude || undefined} onClick={onClick} disabled={disabled}>
      {children}
      {count !== undefined && <span className="mkc-chip-n">{formatNumber(count)}</span>}
    </button>
  );
}

function Section({ title, aside, children }) {
  return (
    <div className="mkc-section">
      <div className="mkc-section-title"><div>{title}</div>{aside && <div className="mkc-small mkc-muted">{aside}</div>}</div>
      {children}
    </div>
  );
}

export default function StepAudience({ audience: raw, onChange, disabled, onCount, onOptions }) {
  const api = useApi();
  const audience = normalizeAudience(raw);
  const [options, setOptions] = useState(null);
  const [optError, setOptError] = useState(null);
  const [preview, setPreview] = useState(null);
  const [countedKey, setCountedKey] = useState(null);
  const [countError, setCountError] = useState(null);
  const [showAllTags, setShowAllTags] = useState(false);
  const countReq = useRef(0);
  const onCountRef = useRef(onCount);
  const onOptionsRef = useRef(onOptions);
  useEffect(() => { onCountRef.current = onCount; onOptionsRef.current = onOptions; });

  const mode = audience.consentMode;
  useEffect(() => {
    let live = true;
    api("/api/admin/marketing/campaigns/audience", { query: { consentMode: mode } })
      .then((res) => { if (live) { setOptions(res); setOptError(null); onOptionsRef.current?.(res); } })
      .catch((err) => { if (live) setOptError(err.message); });
    return () => { live = false; };
  }, [api, mode]);

  const key = JSON.stringify(audience);
  const counting = countedKey !== key;
  useEffect(() => {
    const my = ++countReq.current;
    const t = setTimeout(async () => {
      try {
        const res = await api("/api/admin/marketing/campaigns/audience", { method: "POST", body: { audience: JSON.parse(key), limit: 6 } });
        if (my !== countReq.current) return;
        setPreview(res);
        setCountError(null);
        onCountRef.current?.(res.count);
      } catch (err) {
        if (my === countReq.current) setCountError(err.message);
      } finally {
        if (my === countReq.current) setCountedKey(key);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [api, key]);

  const set = (patch) => onChange({ ...audience, ...patch });
  const toggle = (field, value) => {
    const list = audience[field] || [];
    set({ [field]: list.includes(value) ? list.filter((x) => x !== value) : [...list, value] });
  };

  const tags = useMemo(() => options?.tags || [], [options]);
  const visibleTags = showAllTags ? tags : tags.slice(0, 24);
  const exclusions = audience.excludeLists.length + audience.excludeSegments.length + audience.excludeTags.length;
  const noContacts = options && options.totalAllEligible === 0;

  return (
    <fieldset className="mkc-fieldset" disabled={disabled}>
      <legend className="mk-sr-only">Audience</legend>
      <div className="mkc-split">
        <div className="mk-stack">
          {optError && <Notice tone="danger" title="Audience options could not be loaded">{optError}</Notice>}
          {noContacts && (
            <Notice tone="warning" title="You have no contacts to email yet" action={<Link className="mk-btn mk-btn--sm" href="/admin/marketing/contacts">Go to contacts</Link>}>
              Sync your customers and form leads, or import a CSV, then come back to choose an audience.
            </Notice>
          )}

          <Card title="Who receives this campaign?">
            <div className="mkc-choices mkc-choices--wide" role="radiogroup" aria-label="Audience scope">
              <ChoiceCard
                type="radio" name="mkc-scope" checked={!audience.everyone} onChange={() => set({ everyone: false })}
                title="Specific people" description="Pick categories, lists, segments or tags. Anyone matching at least one choice gets the email, once."
              />
              <ChoiceCard
                type="radio" name="mkc-scope" checked={audience.everyone} onChange={() => set({ everyone: true })}
                title="All contacts" count={options?.total} description="Everyone who can receive marketing email under the consent setting below."
              />
            </div>

            {!audience.everyone && (
              <div style={{ marginTop: 20 }}>
                <Section title="Categories" aside="Where the contact came from">
                  {!options ? (
                    <div className="mkc-choices">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} height={58} radius={8} />)}</div>
                  ) : (
                    <div className="mkc-choices">
                      {options.categories.map((c) => (
                        <ChoiceCard key={c.type} checked={audience.categories.includes(c.type)} onChange={() => toggle("categories", c.type)} title={c.label} count={c.count} description={c.description} />
                      ))}
                    </div>
                  )}
                </Section>

                <Section title="Lists" aside={options ? `${options.lists.length} static ${options.lists.length === 1 ? "list" : "lists"}` : null}>
                  {options && options.lists.length === 0 ? (
                    <div className="mkc-small mkc-muted">No lists yet. <Link className="mk-link" href="/admin/marketing/lists">Create a list</Link> to group contacts by hand.</div>
                  ) : (
                    <div className="mkc-choices">
                      {(options?.lists || []).map((l) => (
                        <ChoiceCard key={l._id} checked={audience.lists.includes(l._id)} onChange={() => toggle("lists", l._id)} title={l.name} count={l.count} description={l.description} dot={l.color || undefined} />
                      ))}
                    </div>
                  )}
                </Section>

                <Section title="Segments" aside="Rule-based, always up to date">
                  {options && options.segments.length === 0 ? (
                    <div className="mkc-small mkc-muted">No segments yet. <Link className="mk-link" href="/admin/marketing/lists">Build a segment</Link> from rules like “ordered in the last 90 days”.</div>
                  ) : (
                    <div className="mkc-choices">
                      {(options?.segments || []).map((l) => (
                        <ChoiceCard key={l._id} checked={audience.segments.includes(l._id)} onChange={() => toggle("segments", l._id)} title={l.name} count={l.count} description={l.description} dot={l.color || undefined} />
                      ))}
                    </div>
                  )}
                </Section>

                <Section title="Tags" aside={tags.length ? `${tags.length} in use` : null}>
                  {options && tags.length === 0 ? (
                    <div className="mkc-small mkc-muted">No tags in use yet.</div>
                  ) : (
                    <div className="mkc-chips" role="group" aria-label="Tags">
                      {visibleTags.map((t) => (
                        <Chip key={t.tag} pressed={audience.tags.includes(t.tag)} onClick={() => toggle("tags", t.tag)} count={t.count}>#{t.tag}</Chip>
                      ))}
                      {tags.length > 24 && (
                        <button type="button" className="mk-btn mk-btn--link mk-btn--sm" onClick={() => setShowAllTags((v) => !v)}>
                          {showAllTags ? "Show fewer" : `Show all ${tags.length}`}
                        </button>
                      )}
                    </div>
                  )}
                </Section>
              </div>
            )}
          </Card>

          <Card title={<span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Ban aria-hidden="true" style={{ width: 15, height: 15 }} />Exclude people{exclusions ? ` (${exclusions})` : ""}</span>}>
            <div className="mk-stack" style={{ gap: 14 }}>
              <div className="mkc-small mkc-muted">Anyone in an excluded list, segment or tag is left out, even if they match your choices above.</div>
              {[...(options?.lists || []), ...(options?.segments || [])].length > 0 && (
                <div>
                  <div className="mkc-small" style={{ fontWeight: 600, marginBottom: 6 }}>Lists and segments</div>
                  <div className="mkc-chips" role="group" aria-label="Exclude lists and segments">
                    {(options?.lists || []).map((l) => (
                      <Chip key={l._id} exclude pressed={audience.excludeLists.includes(l._id)} onClick={() => toggle("excludeLists", l._id)}>{l.name}</Chip>
                    ))}
                    {(options?.segments || []).map((l) => (
                      <Chip key={l._id} exclude pressed={audience.excludeSegments.includes(l._id)} onClick={() => toggle("excludeSegments", l._id)}>{l.name}</Chip>
                    ))}
                  </div>
                </div>
              )}
              {tags.length > 0 && (
                <div>
                  <div className="mkc-small" style={{ fontWeight: 600, marginBottom: 6 }}>Tags</div>
                  <div className="mkc-chips" role="group" aria-label="Exclude tags">
                    {visibleTags.map((t) => (
                      <Chip key={t.tag} exclude pressed={audience.excludeTags.includes(t.tag)} onClick={() => toggle("excludeTags", t.tag)}>#{t.tag}</Chip>
                    ))}
                  </div>
                </div>
              )}
              {options && !tags.length && !(options.lists.length + options.segments.length) && (
                <div className="mkc-small mkc-muted">Nothing to exclude yet: create lists, segments or tags first.</div>
              )}
            </div>
          </Card>

          <Card title={<span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><ShieldCheck aria-hidden="true" style={{ width: 16, height: 16 }} />Consent</span>}>
            <div className="mk-stack" style={{ gap: 12 }}>
              <div className="mkc-choices mkc-choices--wide" role="radiogroup" aria-label="Consent mode">
                <ChoiceCard
                  type="radio" name="mkc-consent" checked={mode === "opted_in"} onChange={() => set({ consentMode: "opted_in" })}
                  title="Subscribed only (recommended)"
                  description="Only people who explicitly opted in: the newsletter form, the checkout or sign-up checkbox, or an import / manual add with consent."
                />
                <ChoiceCard
                  type="radio" name="mkc-consent" checked={mode === "all_eligible"} onChange={() => set({ consentMode: "all_eligible" })}
                  title="All eligible contacts"
                  description="Also people who gave you their email (an order, a form, a question) but never opted in to marketing."
                />
              </div>
              {mode === "all_eligible" && (
                <Notice tone="warning" title="Use this only for email people would expect">
                  Contacts who never opted in did not ask for marketing. Send them only messages they would reasonably expect, such as an important
                  change to an order or service. Promotions to people who never opted in can break anti-spam rules (GDPR, CAN-SPAM) and hurt deliverability for everyone.
                </Notice>
              )}
              <div className="mkc-small mkc-muted" style={{ display: "flex", gap: 6 }}>
                <UserRoundX aria-hidden="true" style={{ width: 14, height: 14, flex: "none", marginTop: 1 }} />
                Unsubscribed, bounced and complained contacts never receive marketing email, whatever you choose here.
              </div>
            </div>
          </Card>
        </div>

        <div className="mkc-split-side">
          <Card>
            <div className="mkc-count-card" aria-live="polite" aria-busy={counting || undefined}>
              <div className="mkc-count-label">Recipients</div>
              <div className="mkc-count">
                {preview ? formatNumber(preview.count) : <Skeleton width={120} height={40} />}
                {counting && <LoaderCircle className="mk-spin" aria-label="Updating count" />}
              </div>
              <div className="mkc-count-sub">
                {!preview ? "Counting…" : !preview.selected ? "Choose who should receive this campaign." : preview.count === 0 ? "Nobody matches these choices yet." : `${preview.count === 1 ? "person" : "people"} will receive this email, each exactly once.`}
              </div>
              {countError && <Notice tone="danger">{countError}</Notice>}
              {preview?.selected && (
                <div className="mkc-count-lines">
                  {mode === "all_eligible" && preview.notOptedIn > 0 && (
                    <div className="mkc-count-line"><CircleAlert aria-hidden="true" style={{ color: "var(--mk-warning)" }} />{formatNumber(preview.notOptedIn)} of them never opted in</div>
                  )}
                  {preview.suppressed > 0 && (
                    <div className="mkc-count-line"><UserRoundX aria-hidden="true" />{formatNumber(preview.suppressed)} left out: unsubscribed, bounced or complained</div>
                  )}
                  {mode === "opted_in" && options && options.totalAllEligible > options.total && (
                    <div className="mkc-count-line"><Users aria-hidden="true" />Subscribed contacts only</div>
                  )}
                </div>
              )}
              {preview?.sample?.length > 0 && (
                <div>
                  <div className="mkc-small mkc-muted" style={{ margin: "4px 0 2px" }}>A few of them</div>
                  <div className="mkc-sample">
                    {preview.sample.map((c) => (
                      <div className="mkc-sample-row" key={c._id}>
                        <div className="mkc-sample-who">
                          <div className="mkc-sample-name">{c.name || c.email}</div>
                          {c.name && <div className="mkc-sample-email">{c.email}</div>}
                        </div>
                        <StatusBadge status={c.status} />
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {preview?.selected && preview.count === 0 && !counting && (
                <EmptyState compact icon={Users} title="No recipients" body={mode === "opted_in" ? "Nobody in this selection has opted in. Widen the selection or check the consent setting." : "Widen the selection or remove an exclusion."} />
              )}
            </div>
          </Card>
        </div>
      </div>
    </fieldset>
  );
}
