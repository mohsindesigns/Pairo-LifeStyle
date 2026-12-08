"use client";

// Minimal rich-text editor for the text block. Only produces what the email renderer keeps:
// paragraphs, bold, italic, links, bullet and numbered lists, line breaks. `mergeTags` replaces the
// email merge tags in the inserter (the sign-up form builder has its own).

import { useEffect, useState } from "react";
import { useEditor, EditorContent, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Italic, Link2, List, ListOrdered, Unlink, Check, X } from "lucide-react";
import { MergeTagMenu } from "./MergeTagInput";
import { isValidLink } from "./blocks";

export default function RichTextEditor({ value, onChange, invalid, ariaLabel = "Text", mergeTags }) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkValue, setLinkValue] = useState("");
  const [linkError, setLinkError] = useState("");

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
        underline: false,
        dropcursor: false,
        gapcursor: false,
        link: {
          openOnClick: false,
          autolink: true,
          linkOnPaste: true,
          defaultProtocol: "https",
          protocols: ["mailto"],
          HTMLAttributes: { rel: null, target: null, class: null },
        },
      }),
    ],
    content: value || "",
    editorProps: { attributes: { "aria-label": ariaLabel, role: "textbox", "aria-multiline": "true" } },
    onUpdate: ({ editor: ed }) => onChange(ed.getHTML()),
  });

  // Keep the editor in step when the value changes from outside (undo / redo).
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const current = editor.getHTML();
    if ((value || "") !== current && !editor.isFocused) {
      editor.commands.setContent(value || "", { emitUpdate: false });
    }
  }, [editor, value]);

  const state = useEditorState({
    editor,
    selector: ({ editor: ed }) =>
      ed
        ? {
            bold: ed.isActive("bold"),
            italic: ed.isActive("italic"),
            link: ed.isActive("link"),
            bullet: ed.isActive("bulletList"),
            ordered: ed.isActive("orderedList"),
          }
        : {},
  });

  const openLink = () => {
    if (!editor) return;
    setLinkValue(editor.getAttributes("link").href || "");
    setLinkError("");
    setLinkOpen(true);
  };
  const applyLink = () => {
    if (!editor) return;
    const href = linkValue.trim();
    if (!href) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      setLinkOpen(false);
      return;
    }
    if (!isValidLink(href)) {
      setLinkError("Use https://…, mailto: or a page path like /shop");
      return;
    }
    if (editor.state.selection.empty && !editor.isActive("link")) {
      editor.chain().focus().insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
    } else {
      editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    }
    setLinkOpen(false);
  };

  const btn = (label, Icon, active, onClick, disabled) => (
    <button
      type="button"
      className="eb-iconbtn"
      title={label}
      aria-label={label}
      aria-pressed={active ? true : false}
      disabled={!editor || disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      <Icon aria-hidden="true" />
    </button>
  );

  return (
    <div className="eb-rte" aria-invalid={invalid ? true : undefined}>
      <div className="eb-rte-bar" role="toolbar" aria-label="Text formatting">
        {btn("Bold (Ctrl+B)", Bold, state?.bold, () => editor.chain().focus().toggleBold().run())}
        {btn("Italic (Ctrl+I)", Italic, state?.italic, () => editor.chain().focus().toggleItalic().run())}
        {btn("Link", Link2, state?.link, openLink)}
        {btn("Remove link", Unlink, false, () => editor.chain().focus().extendMarkRange("link").unsetLink().run(), !state?.link)}
        {btn("Bulleted list", List, state?.bullet, () => editor.chain().focus().toggleBulletList().run())}
        {btn("Numbered list", ListOrdered, state?.ordered, () => editor.chain().focus().toggleOrderedList().run())}
        <span style={{ marginLeft: "auto" }}>
          <MergeTagMenu
            buttonClassName="eb-iconbtn"
            onPick={(tag) => editor?.chain().focus().insertContent(tag).run()}
            exclude={["{{unsubscribe_url}}", "{{preferences_url}}"]}
            tags={mergeTags}
          />
        </span>
      </div>
      {linkOpen && (
        <div className="eb-rte-link">
          <input
            className="eb-input"
            autoFocus
            value={linkValue}
            placeholder="https://… or /shop or mailto:"
            aria-label="Link address"
            aria-invalid={linkError ? true : undefined}
            onChange={(e) => {
              setLinkValue(e.target.value);
              setLinkError("");
            }}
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
          <button type="button" className="eb-iconbtn" title="Apply link" aria-label="Apply link" onClick={applyLink}>
            <Check aria-hidden="true" />
          </button>
          <button type="button" className="eb-iconbtn" title="Cancel" aria-label="Cancel" onClick={() => setLinkOpen(false)}>
            <X aria-hidden="true" />
          </button>
        </div>
      )}
      {linkOpen && linkError && (
        <p className="eb-error" style={{ padding: "4px 8px 0" }}>
          {linkError}
        </p>
      )}
      <div className="eb-rte-content">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
