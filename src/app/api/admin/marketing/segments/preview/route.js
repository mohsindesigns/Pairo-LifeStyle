import { NextResponse } from "next/server";
import { previewRules, previewAudience } from "@/lib/marketing/segments";
import { requireMarketing, errorResponse, jsonError } from "../../contacts/_lib/audience-server";

export const dynamic = "force-dynamic";

// POST /api/admin/marketing/segments/preview
//   { rules: { match, conditions }, limit? }   -> { count, subscribed, sample }  (every matching contact, any status)
//   { audience: { categories, lists, segments, tags, excludeLists, excludeTags, consentMode }, limit? }
//                                              -> { count, sample }  (what a campaign would actually reach: consent-gated)
// Invalid rules -> 400 with a readable message.
export async function POST(req) {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return jsonError("The request body must be JSON.", 400);
    const limit = Math.min(25, Math.max(0, parseInt(body.limit ?? 8, 10) || 0));
    if (body.audience && typeof body.audience === "object") {
      return NextResponse.json(await previewAudience(body.audience, limit));
    }
    if (body.rules && typeof body.rules === "object") {
      return NextResponse.json(await previewRules(body.rules, limit));
    }
    return jsonError("Send rules or an audience to preview.", 400);
  } catch (e) {
    return errorResponse(e, "segments.preview");
  }
}
