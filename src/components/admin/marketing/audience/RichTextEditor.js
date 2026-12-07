"use client";

// Compact rich-text editor for one-off emails: bold, italic, underline, links, lists, undo/redo.
// Output is the limited HTML an email can carry (p, strong, em, u, a, ul/ol/li, br).
import { useState } from "react";
import { useEditor, useEditorState, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extensions";
import { Bold, Italic, Underline, Link2, Link2Off, List, ListOrdered, Undo2, Redo2 } from "lucide-react";

function normalizeUrl(raw) {
  const v = String(raw || "").trim();
  if (!v) return "";
  if (/^(https?:|mailto:|tel:)/i.test(v)) return v;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return `mailto:${v}`;
  return `https://${v.replace(/^\/+/, "")}`;
}

/**
 * props: value (initial HTML), onChange(html, text), placeholder, ariaLabel, onReady(editor)
 */
export default function RichTextEditor({ value = "", onChange, placeholder = "Write your message…", ariaLabel = "Message", onReady, id }) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: false,
        codeBlock: false,
        code: false,
        blockquote: false,
        horizontalRule: false,
        strike: false,
        link: { openOnClick: false, autolink: true, protocols: ["mailto", "tel"], HTMLAttributes: { rel: "noopener", target: "_blank" } },
      }),
      Placeholder.configure({ placeholder }),
    ],
    content: value,
    editorProps: {
      attributes: { "aria-label": ariaLabel, role: "textbox", "aria-multiline": "true", ...(id ? { id } : {}) },
    },
    onCreate: ({ editor: ed }) => onReady?.(ed),
    onUpdate: ({ editor: ed }) => onChange?.(ed.isEmpty ? "" : ed.getHTML(), ed.getText()),
  });

  const state = useEditorState({
    editor,
    selector: ({ editor: ed }) =>
      ed
        ? {
            bold: ed.isActive("bold"),
            italic: ed.isActive("italic"),
            underline: ed.isActive("underline"),
            link: ed.isActive("link"),
            bullet: ed.isActive("bulletList"),
            ordered: ed.isActive("orderedList"),
            canUndo: ed.can().undo(),
            canRedo: ed.can().redo(),
          }
        : {},
  });

  const run = (fn) => () => editor && fn(editor.chain().focus()).run();
  const applyLink = () => {
    const url = normalizeUrl(linkUrl);
    if (!editor) return;
    if (!url) editor.chain().focus().extendMarkRange("link").unsetLink().run();
    else editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
    setLinkOpen(false);
    setLinkUrl("");
  };

  const btn = (label, Icon, active, onClick, disabled) => (
    <button type="button" className="mk-iconbtn" aria-label={label} title={label} aria-pressed={active ? "true" : "false"} onClick={onClick} disabled={!editor || disabled}>
      <Icon aria-hidden="true" />
    </button>
  );

  return (
    <div className="mka-editor">
      <div className="mka-editor-bar" role="toolbar" aria-label="Formatting">
        {btn("Bold", Bold, state?.bold, run((c) => c.toggleBold()))}
        {btn("Italic", Italic, state?.italic, run((c) => c.toggleItalic()))}
        {btn("Underline", Underline, state?.underline, run((c) => c.toggleUnderline()))}
        <span className="mka-editor-sep" aria-hidden="true" />
        {btn(state?.link ? "Edit link" : "Add link", Link2, state?.link, () => {
          setLinkUrl(editor?.getAttributes("link")?.href || "");
          setLinkOpen((o) => !o);
        })}
        {state?.link && btn("Remove link", Link2Off, false, run((c) => c.extendMarkRange("link").unsetLink()))}
        <span className="mka-editor-sep" aria-hidden="true" />
        {btn("Bulleted list", List, state?.bullet, run((c) => c.toggleBulletList()))}
        {btn("Numbered list", ListOrdered, state?.ordered, run((c) => c.toggleOrderedList()))}
        <span className="mka-editor-sep" aria-hidden="true" />
        {btn("Undo", Undo2, false, run((c) => c.undo()), !state?.canUndo)}
        {btn("Redo", Redo2, false, run((c) => c.redo()), !state?.canRedo)}
      </div>
      {linkOpen && (
        <div className="mka-editor-bar" style={{ gap: 6, alignItems: "center" }}>
          <input
            className="mk-input mk-input--sm"
            style={{ flex: "1 1 200px", minWidth: 0 }}
            placeholder="https://… or an email address"
            value={linkUrl}
            aria-label="Link address"
            autoFocus
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyLink();
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setLinkOpen(false);
              }
            }}
          />
          <button type="button" className="mk-btn mk-btn--sm mk-btn--primary" onClick={applyLink}>
            Apply
          </button>
          <button type="button" className="mk-btn mk-btn--sm" onClick={() => setLinkOpen(false)}>
            Cancel
          </button>
        </div>
      )}
      <div className="mka-editor-area">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
