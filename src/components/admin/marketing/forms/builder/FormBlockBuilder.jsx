"use client";

// Drag & drop builder of a sign-up form: the shared BlockBuilder (the email builder's library,
// layers, canvas overlay, settings, undo and keyboard) with the form kits, the storefront renderer
// as the canvas and the form's design panel. Two canvases: the form, and "After sign-up" (the
// thank-you view); undo / redo covers both and the design.
//
//   <FormBlockBuilder form={form} value={form.blocks} onChange={(blocks) => …} />

import { useCallback, useMemo, useState } from "react";
import { FileText, PartyPopper } from "lucide-react";
import BlockBuilder from "@/components/admin/marketing/builder/BlockBuilder";
import { normalizeFormDesign, prepareFormBlockList, validateFormBlockList } from "@/lib/signupForms/blocks";
import { FORM_KITS } from "./formKit";
import FormCanvas from "./FormCanvas";
import FormDesignPanel from "./FormDesignPanel";

const prepareForm = (list) => prepareFormBlockList(list, "form");
const prepareSuccess = (list) => prepareFormBlockList(list, "success");
const EMPTY = { design: {}, form: [], success: [] };

export default function FormBlockBuilder({ form, value, onChange }) {
  const [state, setState] = useState("form");
  const content = value || EMPTY;
  const design = content.design || EMPTY.design;
  const builderValue = useMemo(() => ({ design, form: content.form, success: content.success }), [design, content.form, content.success]);
  const cleanDesign = useMemo(() => normalizeFormDesign(design), [design]);
  const validate = useCallback((blocks) => validateFormBlockList(blocks, state, cleanDesign), [state, cleanDesign]);
  // What block settings read besides the block: the design (inherited colours) and the form type.
  const remote = useMemo(() => ({ design: cleanDesign, formType: form.type || "popup" }), [cleanDesign, form.type]);
  // Only what the canvas renderer reads from the form (not its rules or name edits).
  const canvasForm = useMemo(
    () => ({ _id: form._id, name: form.name, type: form.type, kind: "signup", afterSignup: form.afterSignup }),
    [form._id, form.name, form.type, form.afterSignup]
  );

  return (
    <BlockBuilder
      kit={FORM_KITS[state]}
      value={builderValue}
      onChange={onChange}
      blocksKey={state}
      normalize={state === "success" ? prepareSuccess : prepareForm}
      validate={validate}
      remote={remote}
      canvasIcon={FileText}
      className="pf-builder"
      topbarStart={
        <>
          <span className="eb-divider-v" aria-hidden="true" />
          <div className="eb-seg" role="tablist" aria-label="What to edit">
            <button type="button" role="tab" className="eb-seg-btn" aria-selected={state === "form"} onClick={() => setState("form")} title="The form people fill in">
              <FileText aria-hidden="true" />
              <span>Form</span>
            </button>
            <button type="button" role="tab" className="eb-seg-btn" aria-selected={state === "success"} onClick={() => setState("success")} title="What people see after signing up">
              <PartyPopper aria-hidden="true" />
              <span>After sign-up</span>
            </button>
          </div>
        </>
      }
      Canvas={FormCanvas}
      canvasProps={{ form: canvasForm, state, design }}
      renderDesign={({ design: d, onChange: setDesign }) => <FormDesignPanel design={d} onChange={setDesign} formType={form.type} />}
    />
  );
}
