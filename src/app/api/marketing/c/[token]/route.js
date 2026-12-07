import { after } from "next/server";
import { recordClick } from "@/lib/marketing/mailer";
import { verifyUrl, isValidTokenShape, marketingBaseUrl } from "@/lib/marketing/tokens";

// Click redirect: /api/marketing/c/<token>?u=<url>&s=<hmac>. Only a URL whose HMAC matches this
// token is ever followed, and only http(s); anything else goes to the store's home page, so this
// can never be used as an open redirect. The click is recorded after the response.

export const dynamic = "force-dynamic";

function redirect(location) {
  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      "Cache-Control": "no-store, private, max-age=0",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

function home() {
  return `${marketingBaseUrl()}/`;
}

function safeTarget(u) {
  if (typeof u !== "string" || !u || u.length > 2000) return null;
  try {
    const url = new URL(u);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password || /[\r\n]/.test(u)) return null;
    return u;
  } catch {
    return null;
  }
}

function isPrefetch(req) {
  const h = (name) => (req.headers.get(name) || "").toLowerCase();
  return h("purpose").includes("prefetch") || h("sec-purpose").includes("prefetch") || h("x-purpose").includes("preview");
}

async function handle(req, params, { record }) {
  const { token } = await params;
  const sp = new URL(req.url).searchParams;
  const u = sp.get("u");
  const s = sp.get("s");
  const target = safeTarget(u);
  if (!isValidTokenShape(token) || !target || !s || !verifyUrl(token, u, s)) return redirect(home());
  if (record && !isPrefetch(req)) {
    after(async () => {
      try {
        await recordClick(token, target);
      } catch (err) {
        console.error("[marketing] click tracking failed:", err?.message || err);
      }
    });
  }
  return redirect(target);
}

export async function GET(req, { params }) {
  return handle(req, params, { record: true });
}

// Link scanners often probe with HEAD: follow the same rules, record nothing.
export async function HEAD(req, { params }) {
  return handle(req, params, { record: false });
}
