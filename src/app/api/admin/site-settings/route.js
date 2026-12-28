import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import SiteConfig from "@/models/SiteConfig";
import { can } from "@/lib/rbac";

// Keys inside `commerce` that other settings pages own and save themselves, path by path: the abandoned-cart recovery
// settings and the scheduler's last-run record (Recovery emails page), DHL Express and the blocked countries
// (Settings > Shipping), the monthly sales target (Analytics > Sales Report) and the US sales tax thresholds (Analytics > Sales Tax Thresholds). This page only sends back its possibly stale copy of them, so they are never written from here.
const COMMERCE_KEYS_SAVED_ELSEWHERE = new Set(['abandonedCart', 'dhl', 'blockedCountries', 'blockedCountriesMessage', 'salesTarget', 'salesTaxNexus']);

// The encrypted DHL password never leaves the server (src/lib/dhl/client.js is its only reader).
function forBrowser(config) {
  const out = JSON.parse(JSON.stringify(config));
  if (out?.commerce?.dhl) delete out.commerce.dhl.passwordEnc;
  return out;
}

export async function GET(req) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "settings.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await dbConnect();
  try {
    let config = await SiteConfig.findOne({ key: 'main' }).lean();
    if (!config) {
      // Auto-create default if missing
      config = await SiteConfig.create({
        key: 'main',
        brand: { name: 'Pairo', tagline: 'Premium Shearling', footerBrandName: 'PAIRO', copyrightText: 'PAIRO — ALL RIGHTS RESERVED © 2026', privacyUrl: '#', termsUrl: '#' },
        headerConfig: { logoUrl: '', navItems: [], megaCategoryIds: [], topOffers: ['Welcome to Pairo'] },
        footerConfig: { logoUrl: '', newsletterHeading: 'Elite List', newsletterPlaceholder: 'JOIN THE LIST', footerCategoryIds: [], footerBlogIds: [], footerCustomLinks: [], footerCustomLinksHeading: 'Information' },
        socialLinks: [
          { platform: 'facebook', url: '', enabled: false },
          { platform: 'instagram', url: '', enabled: false },
          { platform: 'twitter', url: '', enabled: false },
          { platform: 'linkedin', url: '', enabled: false },
          { platform: 'youtube', url: '', enabled: false },
          { platform: 'tiktok', url: '', enabled: false },
        ]
      });
      config = config.toObject();
    }
    if (!config.popup) {
      config.popup = {
        enabled: false,
        kind: 'announcement',
        bannerUrl: '',
        badgeText: '',
        title: '',
        description: '',
        buttonLabel: '',
        buttonLink: '',
        openInNewTab: false,
        delaySeconds: 1,
        frequency: 'session',
        pageRule: 'all',
        pagePaths: [],
      };
    }
    config.floatingReviews = { enabled: true, label: 'Reviews', topOffset: 50, ...(config.floatingReviews || {}) };
    return NextResponse.json(forBrowser(config));
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PUT(req) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "settings.edit")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await dbConnect();
  try {
    const body = await req.json();
    // Strip mongo internals
    const { _id, __v, createdAt, updatedAt, ...cleanBody } = body;

    // The page sends back the whole config it loaded. Some keys inside `commerce` belong to other pages
    // (COMMERCE_KEYS_SAVED_ELSEWHERE): writing the page's possibly stale copy would silently undo a change another admin
    // just made there (for example switching the recovery emails back on, or DHL back to the test environment). So
    // `commerce` is saved key by key, and those keys are never written from here.
    const { commerce, ...rest } = cleanBody;
    const changes = { ...rest };
    if (commerce && typeof commerce === 'object' && !Array.isArray(commerce)) {
      for (const [key, value] of Object.entries(commerce)) {
        if (COMMERCE_KEYS_SAVED_ELSEWHERE.has(key)) continue;
        changes[`commerce.${key}`] = value;
      }
    }

    const updated = await SiteConfig.findOneAndUpdate(
      { key: 'main' },
      { $set: changes },
      { upsert: true, new: true, runValidators: false }
    );

    revalidatePath('/', 'layout');

    return NextResponse.json(forBrowser(updated.toObject()));
  } catch (error) {
    console.error("[SiteSettings PUT]", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
// Trigger HMR for schema updates
