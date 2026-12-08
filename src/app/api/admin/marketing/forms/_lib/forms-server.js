// Helpers for the sign-up forms admin API. Not a route.
import { revalidatePath } from "next/cache";
import { normalizeFormInput, blankForm } from "@/lib/signupForms/defaults";
import { checkFormHtml, sanitizeFormHtml } from "@/lib/signupForms/html";
import { checkFormBlocks } from "@/lib/signupForms/blocks";
import { HttpError } from "../../contacts/_lib/audience-server";

/** A create/update body as the stored form: cleaned, clamped, HTML sanitised. */
export function readFormInput(body, existing) {
  if (!body || typeof body !== "object") throw new HttpError("The request body must be JSON.");
  const base = existing ? { ...blankForm(existing.type), ...existing } : blankForm(body.type);
  const merged = existing ? { ...existing, ...body } : body;
  const out = normalizeFormInput(merged, base);
  if (!out.name) throw Object.assign(new HttpError("Give the form a name."), { field: "name" });
  out.html = sanitizeFormHtml(out.html);
  if (out.status === "live" && out.kind !== "announcement" && out.contentMode === "html" && !checkFormHtml(out.html).ok) {
    throw Object.assign(new HttpError("The HTML needs {{ form_start }}, {{ email_input }}, {{ submit_button }} and {{ form_end }} before the form can go live."), { field: "html" });
  }
  if (out.status === "live" && out.kind !== "announcement" && out.contentMode === "blocks" && !checkFormBlocks(out.blocks).ok) {
    throw Object.assign(new HttpError("Add an Email field and a Submit button in the drag & drop builder before the form can go live."), { field: "blocks" });
  }
  return out;
}

/** The storefront caches the layout (forms are part of its site data): refresh it after a change. */
export function refreshStorefront() {
  try {
    revalidatePath("/", "layout");
  } catch {
    // outside a request (tests)
  }
}

export function shapeForm(doc, stats = {}) {
  const s = stats[String(doc._id)] || { views: 0, signups: 0 };
  return {
    ...doc,
    _id: String(doc._id),
    stats: { views: s.views, signups: s.signups, rate: s.views ? s.signups / s.views : 0 },
  };
}
