// Countries whose visitors cannot open the website at all (ISO 3166-1 alpha-2, as Cloudflare's CF-IPCountry header sends them).
// This is separate from the checkout's blocked shipping countries (SiteConfig.commerce.blockedCountries).
export const BLOCKED_VISITOR_COUNTRIES = ["IN", "IL"];

export function isBlockedVisitorCountry(code) {
  if (!code) return false;
  return BLOCKED_VISITOR_COUNTRIES.includes(String(code).trim().toUpperCase());
}

const PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Not available in your region</title>
<style>
  html,body{margin:0;height:100%;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#fafaf8;color:#111}
  main{min-height:100%;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;text-align:center}
  h1{font-size:18px;letter-spacing:.08em;text-transform:uppercase;margin:0 0 10px}
  p{font-size:14px;color:#555;margin:0;max-width:420px;line-height:1.6}
</style>
</head>
<body><main><div><h1>Not available in your region</h1><p>Sorry, this website is not available in your country.</p></div></main></body>
</html>`;

/** A 403 page for blocked visitors; never cached, so a visitor from another country is not served it. */
export function blockedVisitorResponse() {
  return new Response(PAGE, {
    status: 403,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
