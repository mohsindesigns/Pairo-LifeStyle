/** @type {import('next').NextConfig} */
const nextConfig = {
  // No "X-Powered-By: Next.js" header (it only tells attackers what to try).
  poweredByHeader: false,
  experimental: {
    // admin 3D rack accepts .glb uploads up to 70MB through the /api/admin proxy matcher (default cap is 10MB)
    proxyClientMaxBodySize: "75mb",
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**",
      },
      {
        protocol: "http",
        hostname: "**",
      },
    ],
  },
  async redirects() {
    return [
      {
        source: "/home",
        destination: "/",
        permanent: true,
      },
    ];
  },
  async headers() {
    const isProd = process.env.NODE_ENV === "production";

    // Google Ads / GA4 / Tag Manager hosts, per Google's CSP guide
    // (developers.google.com/tag-platform/security/guides/csp). Without these the browser silently
    // blocks Google Ads conversion + remarketing requests (googleads.g.doubleclick.net, googleadservices.com),
    // so ads report no conversions even though the tags are "connected". Country google.<tld> hosts are
    // where Google sends some ad pings for visitors in that country.
    const googleTagHosts = "https://*.googletagmanager.com https://tagmanager.google.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://www.google.com";
    const googleConnectHosts = "https://*.googletagmanager.com https://*.g.doubleclick.net https://ad.doubleclick.net https://www.googleadservices.com https://pagead2.googlesyndication.com https://*.google.com https://www.google.com.pk https://www.google.ae https://www.google.co.uk https://www.google.ca https://www.google.com.au";
    // Microsoft Clarity (loaded through the GTM container)
    const clarityHosts = "https://www.clarity.ms https://*.clarity.ms https://c.bing.com";
    // Pinterest tag: core.js and main.js come from s.pinimg.com, which then loads token_create.js from ct.pinterest.com
    // and frames ct.pinterest.com (Pinterest's first-party token). Blocking either loses conversion matching.
    const pinterestScriptHosts = "https://s.pinimg.com https://ct.pinterest.com";
    // LeadOS: its script and the events it sends (fetch / sendBeacon) are both on this host.
    const leadOsHost = "https://t.leadrixo.com";
    // Live-chat widget (src/components/common/ChatWidget.js): loader/widget scripts and REST on the chat API host,
    // plus its Socket.IO websocket (wss://). Empty when NEXT_PUBLIC_CHAT_API is unset.
    let chatScriptHost = "", chatConnectHosts = "";
    try {
      if (process.env.NEXT_PUBLIC_CHAT_API) {
        chatScriptHost = new URL(process.env.NEXT_PUBLIC_CHAT_API).origin;
        chatConnectHosts = `${chatScriptHost} ${chatScriptHost.replace(/^http/, "ws")}`;
      }
    } catch (err) {}

    // Content Security Policy
    const cspHeader = [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com https://static.cloudflareinsights.com https://www.googletagmanager.com ${googleTagHosts} ${clarityHosts} https://connect.facebook.net https://js.stripe.com https://pay.google.com https://analytics.ahrefs.com ${pinterestScriptHosts} ${leadOsHost} ${chatScriptHost}`,
      "frame-src 'self' https://challenges.cloudflare.com https://js.stripe.com https://hooks.stripe.com https://pay.google.com https://td.doubleclick.net https://*.doubleclick.net https://www.googletagmanager.com https://ct.pinterest.com",
      `connect-src 'self' https://challenges.cloudflare.com https://api.cloudinary.com https://res.cloudinary.com https://*.mongodb.net https://analytics.google.com https://*.google-analytics.com https://*.analytics.google.com https://stats.g.doubleclick.net ${googleConnectHosts} ${clarityHosts} https://api.stripe.com https://m.stripe.com https://m.stripe.network https://analytics.ahrefs.com https://ct.pinterest.com https://*.pinterest.com ${leadOsHost} ${chatConnectHosts}`,
      "img-src 'self' data: blob: https: http:",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'self'",
    ].join("; ");

    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "Content-Security-Policy",
            value: cspHeader,
          },
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "X-XSS-Protection",
            value: "1; mode=block",
          },
          {
            key: "X-DNS-Prefetch-Control",
            value: "on",
          },
          ...(isProd
            ? [
                {
                  key: "Strict-Transport-Security",
                  value: "max-age=63072000; includeSubDomains; preload",
                },
              ]
            : []),
        ],
      },
    ];
  },
};

export default nextConfig;
