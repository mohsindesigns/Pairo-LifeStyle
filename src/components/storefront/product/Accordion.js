"use client";

// One row of the product page's details: a hairline, the title, a plus that turns into a minus. Content stays in the
// page (hidden, not removed) so search engines and in-page find still see it.
import { useId, useState } from "react";
import { Plus, Minus } from "lucide-react";

export default function Accordion({ title, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className="border-b border-line">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-4 py-5 text-left font-[family-name:var(--font-ui)] text-[12px] font-medium uppercase tracking-[0.14em] text-ink"
      >
        {title}
        {open ? <Minus className="w-4 h-4 shrink-0" strokeWidth={1.5} aria-hidden="true" /> : <Plus className="w-4 h-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />}
      </button>
      <div
        id={id}
        className="grid transition-[grid-template-rows] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{ gridTemplateRows: open ? "1fr" : "0fr" }}
      >
        <div className="overflow-hidden" aria-hidden={!open}>
          <div className="pb-6">{children}</div>
        </div>
      </div>
    </div>
  );
}
