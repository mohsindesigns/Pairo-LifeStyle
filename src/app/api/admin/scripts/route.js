import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import Script from "@/models/Script";
import { can, isSuperAdmin } from "@/lib/rbac";
import { logAction } from "@/lib/audit";
import { slugifyScriptName, slugCandidate, firstFreeSlug, scriptListFilter } from "./helpers";

export async function GET(req) {
    const session = await getServerSession(authOptions);
    if (!session || !session.user.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    if (!can(session.user, "scripts.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    await dbConnect();
    try {
        // Live scripts by default; ?trash=1 = only the Trash, ?scope=all = both.
        const filter = scriptListFilter(new URL(req.url).searchParams);
        const scripts = await Script.find(filter).sort({ priority: 1, createdAt: -1 }).lean();
        return NextResponse.json(scripts);
    } catch (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}

export async function POST(req) {
    const session = await getServerSession(authOptions);
    if (!session || !session.user.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    if (!can(session.user, "scripts.create")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    // Custom scripts run on every shop page, with the visitor's (or a signed-in admin's) session.
    if (!isSuperAdmin(session.user)) return NextResponse.json({ error: "Only a Super Admin can add or change custom scripts: a script runs on every page of the shop." }, { status: 403 });

    await dbConnect();
    try {
        const body = await req.json();
        const { name, type, location, code, templateConfig, isActive } = body;

        // 1. Script Size Validation (Max 100KB per script)
        const scriptSize = JSON.stringify(body).length;
        if (scriptSize > 102400) {
            return NextResponse.json({ error: "Script payload exceeds 100KB limit." }, { status: 400 });
        }

        // 2. Basic Dangerous Pattern Detection
        // Note: <iframe> is intentionally allowed — standard integrations (GTM noscript
        // fallback, YouTube embeds, payment provider widgets) legitimately require it,
        // and this endpoint already requires scripts.create/scripts.edit permission.
        const dangerousPatterns = [/document\.write\(/i];
        if (code && dangerousPatterns.some(p => p.test(code))) {
            return NextResponse.json({ error: "Script contains prohibited patterns (document.write)." }, { status: 400 });
        }

        if (!name || !type || !location) {
            return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
        }

        // Slugs are unique: a second "Google Analytics" becomes google-analytics-2 instead of a
        // duplicate-key error.
        const base = slugifyScriptName(name);
        const slug = await firstFreeSlug((n) => slugCandidate(base, n), (s) => Script.exists({ slug: s }));

        const { auditLog, version, isDeleted, deletedAt, slug: _ignoredSlug, ...cleanBody } = body;
        
        const newScript = await Script.create({
            ...cleanBody,
            slug,
            createdBy: session.user.id,
            updatedBy: session.user.id,
            auditLog: [{ action: 'CREATE', by: session.user.id, at: new Date() }]
        });

        await logAction(req, session, 'CREATE_SCRIPT', 'script', {
            after: newScript,
            message: `Created new tracking script: ${name}`
        });

        return NextResponse.json(newScript, { status: 201 });
    } catch (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}
