import { after } from "next/server";
import { recordOpen } from "@/lib/marketing/mailer";
import { isValidTokenShape } from "@/lib/marketing/tokens";

// Open-tracking pixel: always answers with a 1x1 transparent GIF (never an error, never cached) and
// records the open after the response. Prefetches and HEAD probes are not counted; repeats within
// 30 s are de-duplicated in recordOpen.

export const dynamic = "force-dynamic";

const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

function pixel() {
  return new Response(GIF, {
    status: 200,
    headers: {
      "Content-Type": "image/gif",
      "Content-Length": String(GIF.length),
      "Cache-Control": "no-store, no-cache, must-revalidate, private, max-age=0",
      Pragma: "no-cache",
      Expires: "0",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function isPrefetch(req) {
  const h = (name) => (req.headers.get(name) || "").toLowerCase();
  return h("purpose").includes("prefetch") || h("sec-purpose").includes("prefetch") || h("x-purpose").includes("preview") || h("x-moz").includes("prefetch");
}

export async function GET(req, { params }) {
  const { token: raw } = await params;
  const token = String(raw || "").replace(/\.(gif|png)$/i, "");
  if (isValidTokenShape(token) && !isPrefetch(req)) {
    after(async () => {
      try {
        await recordOpen(token);
      } catch (err) {
        console.error("[marketing] open tracking failed:", err?.message || err);
      }
    });
  }
  return pixel();
}

export async function HEAD() {
  return new Response(null, { status: 200, headers: { "Content-Type": "image/gif", "Cache-Control": "no-store" } });
}
