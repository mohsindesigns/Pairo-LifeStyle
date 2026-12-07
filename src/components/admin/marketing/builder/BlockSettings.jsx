"use client";

// Settings panel for the selected block. `patch(props, field)` merges props into the block; `field`
// lets the builder's undo history group keystrokes in one field into a single step.

import { useId, useState } from "react";
import Link from "next/link";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Copy,
  ImagePlus,
  Info,
  Lock,
  Plus,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import MediaPickerModal from "@/components/admin/MediaPickerModal";
import { BLOCK_LABELS, COLUMN_CHILD_TYPES, SOCIAL_NETWORKS, createBlock } from "./blocks";
import { BlockIcon } from "./icons";
import MergeTagInput from "./MergeTagInput";
import RichTextEditor from "./RichTextEditor";
import ProductPicker, { useProductSummaries } from "./ProductPicker";
import { EbField, Segmented, ColorField, RangeField, Check, Callout } from "./controls";
import Select from "@/components/ui/Select";

const ALIGN = [
  { value: "left", icon: AlignLeft, title: "Align left" },
  { value: "center", icon: AlignCenter, title: "Center" },
  { value: "right", icon: AlignRight, title: "Align right" },
];

const fieldIssues = (issues, field) => (issues || []).filter((i) => i.field === field);

function TextInput({ label, value, onChange, issues, hint, placeholder, mergeTags = false, multiline = false, maxLength = 300, mono = false }) {
  const id = useId();
  const invalid = fieldIssues(issues, "_").length > 0 || (issues || []).some((i) => i.level === "error");
  return (
    <EbField label={label} hint={hint} issues={issues} htmlFor={id}>
      {mergeTags ? (
        <MergeTagInput id={id} value={value} onChange={onChange} placeholder={placeholder} multiline={multiline} maxLength={maxLength} invalid={invalid} />
      ) : multiline ? (
        <textarea id={id} className="eb-textarea" value={value ?? ""} placeholder={placeholder} maxLength={maxLength} aria-invalid={invalid || undefined} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input
          id={id}
          className={`eb-input${mono ? " eb-input--mono" : ""}`}
          value={value ?? ""}
          placeholder={placeholder}
          maxLength={maxLength}
          aria-invalid={invalid || undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </EbField>
  );
}

function LinkInput({ label = "Link", value, onChange, issues, hint }) {
  return (
    <TextInput
      label={label}
      value={value}
      onChange={onChange}
      issues={issues}
      placeholder="https://… or /shop"
      hint={hint || "A full address, a page on this site such as /shop or /contact, or mailto:"}
      maxLength={1000}
    />
  );
}

function ImageFields({ p, patch, issues, nested }) {
  const [pickerOpen, setPickerOpen] = useState(false);
  return (
    <>
      <EbField label="Image" issues={fieldIssues(issues, "src")}>
        {p.src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.src} alt="" style={{ width: "100%", maxHeight: 160, objectFit: "contain", background: "#f0f0f1", display: "block" }} />
        ) : null}
        <div className="eb-row">
          <button type="button" className="eb-btn eb-grow" onClick={() => setPickerOpen(true)}>
            <ImagePlus aria-hidden="true" /> {p.src ? "Replace image" : "Choose from media"}
          </button>
          {p.src && (
            <button type="button" className="eb-iconbtn" title="Remove image" aria-label="Remove image" onClick={() => patch({ src: "" }, "src")}>
              <X aria-hidden="true" />
            </button>
          )}
        </div>
        <input className="eb-input" value={p.src || ""} placeholder="…or paste an image address" aria-label="Image address" onChange={(e) => patch({ src: e.target.value }, "src")} />
      </EbField>
      <TextInput
        label="Alt text"
        value={p.alt}
        onChange={(v) => patch({ alt: v }, "alt")}
        issues={fieldIssues(issues, "alt")}
        hint="Describe the image in a few words. Shown when images are off and read by screen readers."
        maxLength={200}
      />
      <LinkInput label="Link (optional)" value={p.url} onChange={(v) => patch({ url: v }, "url")} issues={fieldIssues(issues, "url")} hint="Where a click on the image goes." />
      <EbField label="Width">
        <Segmented
          label="Image width"
          value={p.width === "full" || !Number(p.width) ? "full" : "custom"}
          onChange={(v) => patch({ width: v === "full" ? "full" : 320 })}
          options={[
            { value: "full", label: "Full width" },
            { value: "custom", label: "Custom" },
          ]}
        />
      </EbField>
      {p.width !== "full" && Number(p.width) > 0 && (
        <RangeField label="Custom width" value={Number(p.width)} min={60} max={nested ? 240 : 520} step={10} onChange={(v) => patch({ width: v }, "width")} />
      )}
      {!nested && <Check label="Edge to edge (no side margins)" checked={p.fullBleed} onChange={(v) => patch({ fullBleed: v })} />}
      <MediaPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Choose an image"
        onSelect={(item) => {
          if (!item?.url) return;
          const next = { src: item.url };
          if (!p.alt && (item.altText || item.title)) next.alt = item.altText || item.title;
          patch(next, "src");
        }}
      />
    </>
  );
}

function ProductsFields({ p, patch, issues }) {
  const [open, setOpen] = useState(false);
  const ids = Array.isArray(p.productIds) ? p.productIds : [];
  const products = useProductSummaries(p.source === "manual" || !p.source ? ids : []);
  const move = (i, d) => {
    const next = [...ids];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    patch({ productIds: next });
  };
  const source = p.source || "manual";
  return (
    <>
      <EbField label="Which products">
        <Segmented
          label="Product source"
          value={source}
          onChange={(v) => patch({ source: v })}
          options={[
            { value: "manual", label: "Hand-picked" },
            { value: "newest", label: "Newest" },
            { value: "featured", label: "Featured" },
          ]}
        />
      </EbField>
      {source === "manual" ? (
        <EbField label={`Products (${ids.length})`} issues={fieldIssues(issues, "productIds")}>
          <div className="eb-plist">
            {products.map((it, i) => (
              <div key={it.id} className="eb-pitem">
                {it.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="eb-pthumb" src={it.photo} alt="" />
                ) : (
                  <span className="eb-pthumb" />
                )}
                <div style={{ flex: "1 1 auto", minWidth: 0, display: "flex", flexDirection: "column" }}>
                  <span className="eb-pname">{it.name}</span>
                  <span className="eb-pprice">{it.missing ? "Unpublished or deleted: it will be skipped" : it.priceLabel}</span>
                </div>
                <button type="button" className="eb-iconbtn eb-iconbtn--sm" title="Move up" aria-label={`Move ${it.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp aria-hidden="true" />
                </button>
                <button type="button" className="eb-iconbtn eb-iconbtn--sm" title="Move down" aria-label={`Move ${it.name} down`} disabled={i === ids.length - 1} onClick={() => move(i, 1)}>
                  <ArrowDown aria-hidden="true" />
                </button>
                <button type="button" className="eb-iconbtn eb-iconbtn--sm eb-iconbtn--danger" title="Remove" aria-label={`Remove ${it.name}`} onClick={() => patch({ productIds: ids.filter((x) => x !== it.id) })}>
                  <X aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
          <button type="button" className="eb-btn eb-btn--block" onClick={() => setOpen(true)}>
            <Plus aria-hidden="true" /> {ids.length ? "Add or remove products" : "Choose products"}
          </button>
        </EbField>
      ) : (
        <>
          <RangeField label="How many" value={Number(p.count) || 4} min={1} max={12} unit="" onChange={(v) => patch({ count: v }, "count")} />
          <Callout icon={Info}>
            {source === "newest"
              ? "Shows the most recently added published products at the moment the email is sent."
              : "Shows products marked Featured in the catalog, topped up with the newest ones if there are not enough."}
          </Callout>
        </>
      )}
      <EbField label="Columns">
        <Segmented
          label="Columns"
          value={Number(p.columns) === 3 ? 3 : 2}
          onChange={(v) => patch({ columns: v })}
          options={[
            { value: 2, label: "2 across" },
            { value: 3, label: "3 across" },
          ]}
        />
      </EbField>
      <Check label="Show prices" checked={p.showPrice !== false} onChange={(v) => patch({ showPrice: v })} />
      <TextInput label="Link label" value={p.buttonLabel} onChange={(v) => patch({ buttonLabel: v }, "buttonLabel")} placeholder="View product" maxLength={40} hint="Leave empty to hide the link under each product." />
      <p className="eb-hint">Each card links to the product page. Prices and photos come from the catalog when the email is sent; unpublished or deleted products are skipped.</p>
      <ProductPicker open={open} onClose={() => setOpen(false)} selectedIds={ids} onChange={(next) => patch({ productIds: next })} />
    </>
  );
}

function SocialFields({ p, patch, issues, remote }) {
  const items = Array.isArray(p.items) ? p.items : [];
  const setItem = (i, v) => patch({ items: items.map((it, j) => (j === i ? { ...it, ...v } : it)) }, `items${i}`);
  const fallback = remote?.data?.social || [];
  return (
    <>
      <EbField label="Profiles" issues={fieldIssues(issues, "items")}>
        <div className="eb-plist">
          {items.map((it, i) => (
            <div key={i} className="eb-row">
              <Select className="eb-select" style={{ width: 120, flex: "none" }} value={it.network || "instagram"} aria-label="Network" onChange={(e) => setItem(i, { network: e.target.value })}>
                {SOCIAL_NETWORKS.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}
                  </option>
                ))}
              </Select>
              <input className="eb-input eb-grow" value={it.url || ""} placeholder="https://…" aria-label="Profile address" onChange={(e) => setItem(i, { url: e.target.value })} />
              <button type="button" className="eb-iconbtn eb-iconbtn--sm eb-iconbtn--danger" aria-label="Remove profile" title="Remove" onClick={() => patch({ items: items.filter((_, j) => j !== i) })}>
                <X aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
        {items.length < 8 && (
          <button type="button" className="eb-btn eb-btn--block" onClick={() => patch({ items: [...items, { network: "instagram", url: "" }] })}>
            <Plus aria-hidden="true" /> Add a profile
          </button>
        )}
      </EbField>
      {!items.some((i) => i.url) && (
        <Callout icon={Info}>
          {fallback.length
            ? `With no profiles here, the links from the store settings are used (${fallback.length}).`
            : "No social links are set in the store settings either, so this block is hidden until you add one here."}
        </Callout>
      )}
      <EbField label="Alignment">
        <Segmented label="Alignment" value={p.align || "center"} onChange={(v) => patch({ align: v })} options={ALIGN} />
      </EbField>
    </>
  );
}

/** Fields for one block (also used for the blocks inside a two-column block). */
export function BlockFields({ block, patch, issues, remote, nested = false }) {
  const p = block.props || {};
  switch (block.type) {
    case "logo":
      return (
        <>
          <EbField label="Style">
            <Segmented
              label="Logo style"
              value={p.layout || "mark_name"}
              onChange={(v) => patch({ layout: v })}
              options={[
                { value: "mark_name", label: "Mark + name" },
                { value: "mark", label: "Mark" },
                { value: "lockup", label: "Full logo" },
              ]}
            />
          </EbField>
          <EbField label="Alignment">
            <Segmented label="Alignment" value={p.align || "center"} onChange={(v) => patch({ align: v })} options={ALIGN} />
          </EbField>
          <RangeField label="Size" value={Number(p.size) || 40} min={24} max={72} onChange={(v) => patch({ size: v }, "size")} />
          <Callout icon={Info}>
            The logo image and store name come from <Link href="/admin/marketing/settings">Marketing settings</Link>. In dark mode, supporting apps show the light version of the mark.
          </Callout>
        </>
      );
    case "heading":
      return (
        <>
          <TextInput label="Heading" value={p.text} onChange={(v) => patch({ text: v }, "text")} issues={fieldIssues(issues, "text")} mergeTags multiline maxLength={200} placeholder="A clear, helpful headline" />
          {!nested && (
            <TextInput label="Eyebrow (optional)" value={p.eyebrow} onChange={(v) => patch({ eyebrow: v }, "eyebrow")} hint="A short label above the heading, in the accent colour." maxLength={60} placeholder="e.g. New arrivals" />
          )}
          <EbField label="Size">
            <Segmented
              label="Heading size"
              value={Number(p.level) || 1}
              onChange={(v) => patch({ level: v })}
              options={[
                { value: 1, label: "Large" },
                { value: 2, label: "Medium" },
                { value: 3, label: "Small" },
              ]}
            />
          </EbField>
          <EbField label="Alignment">
            <Segmented label="Alignment" value={p.align || "center"} onChange={(v) => patch({ align: v })} options={ALIGN} />
          </EbField>
        </>
      );
    case "text":
      return (
        <>
          <EbField label="Text" issues={fieldIssues(issues, "html")}>
            <RichTextEditor value={p.html} onChange={(v) => patch({ html: v }, "html")} invalid={fieldIssues(issues, "html").some((i) => i.level === "error")} />
          </EbField>
          <EbField label="Size">
            <Segmented
              label="Text size"
              value={p.size || "md"}
              onChange={(v) => patch({ size: v })}
              options={[
                { value: "sm", label: "Small" },
                { value: "md", label: "Normal" },
                { value: "lg", label: "Large" },
              ]}
            />
          </EbField>
          <EbField label="Alignment">
            <Segmented label="Alignment" value={p.align || "left"} onChange={(v) => patch({ align: v })} options={ALIGN} />
          </EbField>
          {!nested && <Check label="Highlight panel (grey box with an accent edge)" checked={p.panel} onChange={(v) => patch({ panel: v })} />}
        </>
      );
    case "button":
      return (
        <>
          <TextInput label="Label" value={p.label} onChange={(v) => patch({ label: v }, "label")} issues={fieldIssues(issues, "label")} maxLength={60} placeholder="Browse the catalog" />
          <LinkInput value={p.url} onChange={(v) => patch({ url: v }, "url")} issues={fieldIssues(issues, "url")} />
          <EbField label="Style">
            <Segmented
              label="Button style"
              value={p.variant || "solid"}
              onChange={(v) => patch({ variant: v })}
              options={[
                { value: "solid", label: "Solid" },
                { value: "outline", label: "Outline" },
                { value: "link", label: "Text link" },
              ]}
            />
          </EbField>
          <EbField label="Alignment">
            <Segmented label="Alignment" value={p.align || "center"} onChange={(v) => patch({ align: v })} options={ALIGN} />
          </EbField>
          {p.variant !== "link" && <Check label="Full width" checked={p.fullWidth} onChange={(v) => patch({ fullWidth: v })} />}
          <ColorField label="Colour" value={p.color} onChange={(v) => patch({ color: v }, "color")} allowEmpty emptyLabel="Accent colour" fallback={remote?.design?.accent || "#ee3823"} />
        </>
      );
    case "image":
      return <ImageFields p={p} patch={patch} issues={issues} nested={nested} />;
    case "products":
      return <ProductsFields p={p} patch={patch} issues={issues} />;
    case "blog": {
      const cats = remote?.data?.blogCategories || [];
      return (
        <>
          <RangeField label="Number of posts" value={Number(p.count) || 3} min={1} max={6} unit="" onChange={(v) => patch({ count: v }, "count")} />
          <EbField label="Category">
            <Select className="eb-select" value={p.category || ""} onChange={(e) => patch({ category: e.target.value })}>
              <option value="">All categories</option>
              {cats.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
              {p.category && !cats.some((c) => c.toLowerCase() === String(p.category).toLowerCase()) && <option value={p.category}>{p.category}</option>}
            </Select>
          </EbField>
          <Check label="Show images" checked={p.showImages !== false} onChange={(v) => patch({ showImages: v })} />
          <TextInput label="Link label" value={p.buttonLabel} onChange={(v) => patch({ buttonLabel: v }, "buttonLabel")} placeholder="Read the article" maxLength={40} />
          <Callout icon={Info}>The latest published journal posts are pulled in when the email is sent, so this block stays current.</Callout>
        </>
      );
    }
    case "coupon":
      return (
        <>
          <TextInput label="Code" value={p.code} onChange={(v) => patch({ code: v.toUpperCase().replace(/\s+/g, "") }, "code")} issues={fieldIssues(issues, "code")} maxLength={40} mono placeholder="SPRING10" hint="Create the code under Promotions first, so it works at checkout." />
          <TextInput label="Text above the code" value={p.text} onChange={(v) => patch({ text: v }, "text")} issues={fieldIssues(issues, "text")} mergeTags maxLength={160} />
          <TextInput label="Small print (optional)" value={p.note} onChange={(v) => patch({ note: v }, "note")} multiline maxLength={240} placeholder="When it ends, what it applies to" />
        </>
      );
    case "divider":
      return (
        <EbField label="Style">
          <Segmented
            label="Divider style"
            value={p.style || "line"}
            onChange={(v) => patch({ style: v })}
            options={[
              { value: "line", label: "Thin line" },
              { value: "accent", label: "Accent bar" },
            ]}
          />
        </EbField>
      );
    case "spacer":
      return <RangeField label="Height" value={Number(p.height) || 24} min={4} max={120} step={4} onChange={(v) => patch({ height: v }, "height")} />;
    case "social":
      return <SocialFields p={p} patch={patch} issues={issues} remote={remote} />;
    default:
      return null;
  }
}

function summary(block) {
  const p = block.props || {};
  if (block.type === "heading") return p.text;
  if (block.type === "text") return String(p.html || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (block.type === "button") return p.label;
  if (block.type === "image") return p.alt || p.src;
  return "";
}

function ColumnsFields({ block, patch, issues, remote, openChildId, setOpenChildId }) {
  const p = block.props || {};
  const setSide = (side, list) => patch({ [side]: list });
  const childPatch = (side, childId) => (props, field) =>
    patch({ [side]: (p[side] || []).map((c) => (c.id === childId ? { ...c, props: { ...c.props, ...props } } : c)) }, field ? `${side}:${childId}:${field}` : undefined);
  return (
    <>
      <Check label="Grey panels behind each column" checked={p.panel !== false} onChange={(v) => patch({ panel: v })} />
      {["left", "right"].map((side) => {
        const kids = Array.isArray(p[side]) ? p[side] : [];
        return (
          <EbField key={side} label={side === "left" ? "Left column" : "Right column"}>
            <div className="eb-kids">
              {kids.map((kid, i) => {
                const open = openChildId === kid.id;
                const kidIssues = (issues || []).filter((x) => x.childId === kid.id);
                return (
                  <div key={kid.id} className="eb-kid" data-open={open}>
                    <div
                      className="eb-kid-head"
                      role="button"
                      tabIndex={0}
                      aria-expanded={open}
                      onClick={() => setOpenChildId(open ? null : kid.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setOpenChildId(open ? null : kid.id);
                        }
                      }}
                    >
                      {open ? <ChevronDown aria-hidden="true" size={14} /> : <ChevronRight aria-hidden="true" size={14} />}
                      <span className="eb-layer-icon">
                        <BlockIcon type={kid.type} />
                      </span>
                      <span className="eb-layer-text">
                        <span className="eb-layer-name">{BLOCK_LABELS[kid.type]}</span>
                        <span className="eb-layer-sub">{summary(kid)}</span>
                      </span>
                      {kidIssues.length > 0 && <span className={`eb-dot eb-dot--${kidIssues.some((x) => x.level === "error") ? "error" : "warning"}`} />}
                      <button type="button" className="eb-iconbtn eb-iconbtn--sm" aria-label="Move up" title="Move up" disabled={i === 0} onClick={(e) => { e.stopPropagation(); const next = [...kids]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; setSide(side, next); }}>
                        <ArrowUp aria-hidden="true" />
                      </button>
                      <button type="button" className="eb-iconbtn eb-iconbtn--sm" aria-label="Move down" title="Move down" disabled={i === kids.length - 1} onClick={(e) => { e.stopPropagation(); const next = [...kids]; [next[i + 1], next[i]] = [next[i], next[i + 1]]; setSide(side, next); }}>
                        <ArrowDown aria-hidden="true" />
                      </button>
                      <button type="button" className="eb-iconbtn eb-iconbtn--sm eb-iconbtn--danger" aria-label={`Delete ${BLOCK_LABELS[kid.type]}`} title="Delete" onClick={(e) => { e.stopPropagation(); setSide(side, kids.filter((k) => k.id !== kid.id)); }}>
                        <Trash2 aria-hidden="true" />
                      </button>
                    </div>
                    {open && (
                      <div className="eb-kid-body">
                        <BlockFields block={kid} patch={childPatch(side, kid.id)} issues={kidIssues} remote={remote} nested />
                      </div>
                    )}
                  </div>
                );
              })}
              {kids.length < 6 && (
                <div className="eb-kid-add" aria-label={`Add to the ${side} column`}>
                  {COLUMN_CHILD_TYPES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className="eb-pill"
                      onClick={() => {
                        const child = createBlock(t, t === "heading" ? { level: 3, align: "left" } : t === "text" ? { size: "sm" } : t === "button" ? { variant: "link", align: "left" } : {});
                        setSide(side, [...kids, child]);
                        setOpenChildId(child.id);
                      }}
                    >
                      <Plus aria-hidden="true" /> {BLOCK_LABELS[t]}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </EbField>
        );
      })}
      <p className="eb-hint">On phones the two columns stack, left first.</p>
    </>
  );
}

/** The whole right-hand panel for one selected block. */
export default function BlockSettings({ block, issues, patch, remote, onDuplicate, onDelete, onMove, canMoveUp, canMoveDown, openChildId, setOpenChildId }) {
  if (block.type === "footer") {
    const s = remote?.settings || {};
    return (
      <>
        <div className="eb-props-head">
          <span className="eb-lib-icon">
            <BlockIcon type="footer" />
          </span>
          <div>
            <div className="eb-props-title">Footer</div>
            <div className="eb-props-sub">Required in every marketing email</div>
          </div>
          <span className="eb-props-actions" title="The footer cannot be removed">
            <Lock size={16} aria-hidden="true" color="#8c8f94" />
          </span>
        </div>
        <div className="eb-props">
          <Callout icon={Lock}>
            The footer is locked so every email carries the unsubscribe link, the email-preferences link and your postal address, as the law requires.
          </Callout>
          <EbField label="Store name">
            <div className="eb-hint">{s.fromName || "PAIRO Lifestyle"}</div>
          </EbField>
          <EbField label="Postal address">
            {s.physicalAddress ? (
              <div className="eb-hint" style={{ whiteSpace: "pre-line" }}>
                {s.physicalAddress}
              </div>
            ) : (
              <Callout tone="error" icon={TriangleAlert}>
                No postal address yet. Sending is blocked until you add one.
              </Callout>
            )}
          </EbField>
          <EbField label="Footer text">
            <div className="eb-hint">{s.footerText || "Default: who the email is from."}</div>
          </EbField>
          <Link className="eb-btn eb-btn--block" href="/admin/marketing/settings">
            Edit in Marketing settings
          </Link>
        </div>
      </>
    );
  }
  return (
    <>
      <div className="eb-props-head">
        <span className="eb-lib-icon">
          <BlockIcon type={block.type} />
        </span>
        <div style={{ minWidth: 0 }}>
          <div className="eb-props-title">{BLOCK_LABELS[block.type]}</div>
                  </div>
        <span className="eb-props-actions">
          <button type="button" className="eb-iconbtn eb-iconbtn--sm" title="Move up (Alt+↑)" aria-label="Move block up" disabled={!canMoveUp} onClick={() => onMove(-1)}>
            <ArrowUp aria-hidden="true" />
          </button>
          <button type="button" className="eb-iconbtn eb-iconbtn--sm" title="Move down (Alt+↓)" aria-label="Move block down" disabled={!canMoveDown} onClick={() => onMove(1)}>
            <ArrowDown aria-hidden="true" />
          </button>
          <button type="button" className="eb-iconbtn eb-iconbtn--sm" title="Duplicate (Ctrl+D)" aria-label="Duplicate block" onClick={onDuplicate}>
            <Copy aria-hidden="true" />
          </button>
          <button type="button" className="eb-iconbtn eb-iconbtn--sm eb-iconbtn--danger" title="Delete (Del)" aria-label="Delete block" onClick={onDelete}>
            <Trash2 aria-hidden="true" />
          </button>
        </span>
      </div>
      <div className="eb-props">
        {block.type === "columns" ? (
          <ColumnsFields block={block} patch={patch} issues={issues} remote={remote} openChildId={openChildId} setOpenChildId={setOpenChildId} />
        ) : (
          <BlockFields block={block} patch={patch} issues={issues} remote={remote} />
        )}
      </div>
    </>
  );
}
