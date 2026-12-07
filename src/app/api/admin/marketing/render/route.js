import { renderEmail, resolveEmailData, emailBaseUrl } from "@/lib/marketing/render";
import { getMarketingSettings } from "@/lib/marketing/settings";
import { requireMarketing, readJson, json, errorResponse, badRequest } from "../_lib/http";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/marketing/render
 * { blocks, design?, subject?, preheader?, preview = true, mergePreview?: "sample"|"raw", include?: ["html","data"] }
 * -> { html, text } and, with include "data", { data, settings, baseUrl } (what the builder needs to
 * render the same email in the browser).
 *
 * Previews use the admin's own origin for links and images so they load wherever the dashboard
 * runs; non-preview renders use the configured site URL, exactly as campaigns do.
 */
export async function POST(req) {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    const body = await readJson(req, 1_000_000);
    if (body.blocks !== undefined && !Array.isArray(body.blocks)) throw badRequest("Blocks must be a list.");
    if (Array.isArray(body.blocks) && body.blocks.length > 200) throw badRequest("An email can have at most 200 blocks.");
    if (body.design !== undefined && (typeof body.design !== "object" || Array.isArray(body.design) || body.design === null)) throw badRequest("Design must be an object.");
    const include = Array.isArray(body.include) && body.include.length ? body.include : ["html"];
    const preview = body.preview !== false;
    const baseUrl = preview ? new URL(req.url).origin : emailBaseUrl();
    const settings = await getMarketingSettings();
    const data = await resolveEmailData(body.blocks || [], { meta: include.includes("data") });
    const out = {};
    if (include.includes("html")) {
      const { html, text } = await renderEmail({
        blocks: body.blocks || [],
        design: body.design || {},
        subject: typeof body.subject === "string" ? body.subject.slice(0, 300) : "",
        preheader: typeof body.preheader === "string" ? body.preheader.slice(0, 300) : "",
        settings,
        preview,
        baseUrl,
        mergePreview: body.mergePreview === "raw" ? "raw" : "sample",
        data,
      });
      out.html = html;
      out.text = text;
    }
    if (include.includes("data")) {
      out.data = data;
      out.baseUrl = baseUrl;
      out.settings = {
        fromName: settings.fromName,
        physicalAddress: settings.physicalAddress,
        footerText: settings.footerText,
        brand: settings.brand,
      };
    }
    return json(out);
  } catch (e) {
    return errorResponse(e, "render");
  }
}
