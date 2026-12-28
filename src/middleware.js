import { getToken } from "next-auth/jwt";
import { NextResponse } from "next/server";
import { isBlockedVisitorCountry, blockedVisitorResponse } from "@/lib/geoBlock";

// The jwt callback ends expired staff sessions, but middleware reads the raw cookie, so check here too.
const staffSessionExpired = (token) => Boolean(token?.staffExpiresAt && Date.now() > token.staffExpiresAt);

// Only these paths need the session checks below; every other request just gets the country check.
const needsAuthChecks = (path) =>
    path === "/admin" || path.startsWith("/admin/") || path === "/admin-login" ||
    path.startsWith("/api/admin/") || path.startsWith("/uploads/");

export async function middleware(req) {
    // Visitors from blocked countries (Cloudflare tells us the country) cannot open the site at all.
    const country = req.headers.get("cf-ipcountry") || req.headers.get("x-vercel-ip-country");
    if (isBlockedVisitorCountry(country)) return blockedVisitorResponse();

    if (!needsAuthChecks(req.nextUrl.pathname)) return NextResponse.next();

    // 1. Try default getToken (infers from req.url / NEXTAUTH_URL)
    let token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
    
    // 2. Fallback: Force secure cookie check (Vercel production)
    if (!token) {
        token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET, secureCookie: true });
    }
    
    // 3. Fallback: Force non-secure cookie check (misconfigured environments)
    if (!token) {
        token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET, secureCookie: false });
    }

    const path = req.nextUrl.pathname;

    // Image Direct Extraction & Hotlinking Protection
    if (path.startsWith("/uploads/")) {
        const secFetchDest = req.headers.get("sec-fetch-dest");
        const secFetchMode = req.headers.get("sec-fetch-mode");
        const referer = req.headers.get("referer") || "";
        const host = req.headers.get("host") || "";

        // Block if someone opens the image directly in the URL address bar or "Open image in new tab"
        if (secFetchDest === "document" && secFetchMode === "navigate") {
            return new NextResponse("Access to raw media assets is prohibited.", {
                status: 403,
                headers: { "Content-Type": "text/plain" }
            });
        }

        // Block if hotlinked from an external third-party domain (allow same host, CRM app domain, and localhost)
        // ?em=1 marks images used inside our own emails: some webmail clients send their own site as the Referer, which
        // made the product pictures in the abandoned-cart email show as broken boxes.
        const isAllowedReferer =
            req.nextUrl.searchParams.get("em") === "1" ||
            !referer ||
            referer.includes(host) ||
            referer.includes("localhost") ||
            referer.includes("127.0.0.1") ||
            referer.includes("mohsindesigns.com");

        if (!isAllowedReferer) {
            return new NextResponse("Hotlinking media assets is prohibited.", {
                status: 403,
                headers: { "Content-Type": "text/plain" }
            });
        }

        const res = NextResponse.next();
        res.headers.set("X-Content-Type-Options", "nosniff");
        // Uploaded files are shown as images, never run: even an SVG opened on its own can't run
        // a script or load anything (an <img> ignores this header, so images still display).
        res.headers.set("Content-Security-Policy", "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox");
        return res;
    }

    // 1. API Admin Protection
    if (path.startsWith("/api/admin")) {
        // Allow affiliates to view/download their own verification files through the requests document API route
        if (path === "/api/admin/affiliates/requests/document") {
            if (!token || (!token?.isStaff && !token?.isAffiliate)) {
                const res = NextResponse.json({ error: "Unauthorized" }, { status: 401 });
                res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
                return res;
            }
        } else if (!token || !token?.isStaff || staffSessionExpired(token)) {
            const res = NextResponse.json({ error: "Unauthorized" }, { status: 401 });
            res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
            return res;
        }
        const res = NextResponse.next();
        res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
        return res;
    }

    // 2. Admin Login Route — never index, disable tracking
    if (path === "/admin-login") {
        const requestHeaders = new Headers(req.headers);
        requestHeaders.set("x-is-admin", "true");
        requestHeaders.set("x-pathname", path);
        const res = NextResponse.next({
            request: { headers: requestHeaders }
        });
        res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
        return res;
    }

    // 3. UI Admin Protection
    if (path.startsWith("/admin")) {
        console.log(`[Middleware] Accessing ${path}`);
        
        // If not logged in at all, send to admin login page
        if (!token) {
            console.log(`[Middleware] No token found, redirecting to /admin-login`);
            const redirectRes = NextResponse.redirect(new URL("/admin-login?callbackUrl=" + encodeURIComponent(req.url), req.url));
            redirectRes.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
            return redirectRes;
        }
        // Must be staff to access any /admin route
        if (!token?.isStaff || staffSessionExpired(token)) {
            console.log(`[Middleware] Token found but isStaff is false or the staff session expired, redirecting to /admin-login`);
            const redirectRes = NextResponse.redirect(new URL("/admin-login?error=Unauthorized", req.url));
            redirectRes.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
            return redirectRes;
        }

        // Module-Specific Protection
        const permissions = token.role?.permissions || {};
        const isSuperAdmin = token.role?.slug === 'super-admin';
        
        if (path.startsWith("/admin/customers") && !isSuperAdmin && !permissions.customers?.includes("view")) {
            const redirectRes = NextResponse.redirect(new URL("/admin?error=NoPermission", req.url));
            redirectRes.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
            return redirectRes;
        }
        
        if (path.startsWith("/admin/settings/team") && !isSuperAdmin && !permissions.staff?.includes("view")) {
            const redirectRes = NextResponse.redirect(new URL("/admin?error=NoPermission", req.url));
            redirectRes.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
            return redirectRes;
        }
        
        if (path.startsWith("/admin/settings/roles") && !isSuperAdmin && !permissions.staff?.includes("manage_roles")) {
            const redirectRes = NextResponse.redirect(new URL("/admin?error=NoPermission", req.url));
            redirectRes.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
            return redirectRes;
        }

        // Inject custom headers to allow layout server components to identify admin area
        const requestHeaders = new Headers(req.headers);
        requestHeaders.set("x-is-admin", "true");
        requestHeaders.set("x-pathname", path);

        const res = NextResponse.next({
          request: {
            headers: requestHeaders,
          },
        });
        res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
        return res;
    }

    return NextResponse.next();
}

export const config = {
  // Every request (for the country block), except Next's own build files and image optimizer.
  matcher: ["/((?!_next/static|_next/image).*)"],
};
