import { NextResponse } from 'next/server';
import SiteConfig from '@/models/SiteConfig';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { can } from '@/lib/rbac';
import { logAction } from '@/lib/audit';
import { COUNTRY_NAMES_BY_CODE } from '@/lib/countries';
import { readBlockedCountriesSettings } from '@/lib/restrictedCountries-server';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const MAX_MESSAGE_LENGTH = 500;

async function requirePermission(action = 'manage') {
  const session = await getServerSession(authOptions);
  if (!session || !session.user?.isStaff) {
    return null;
  }
  if (action === 'view') {
    if (!can(session.user, 'settings.view') && !can(session.user, 'settings.manage') && !can(session.user, 'settings.edit')) {
      return null;
    }
  } else {
    if (!can(session.user, 'settings.manage') && !can(session.user, 'settings.edit')) {
      return null;
    }
  }
  return session;
}

// ─── GET /api/admin/shipping/blocked-countries ─────────────────────────────────
// { codes, message }: the list checkout enforces (the built-in default until first saved) and the custom message
// ("" = the default message).
export async function GET() {
  try {
    if (!await requirePermission('view')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const { codes, message } = await readBlockedCountriesSettings();
    return NextResponse.json({ success: true, codes, message });
  } catch (error) {
    console.error('[/api/admin/shipping/blocked-countries GET]', error);
    return NextResponse.json({ error: error.message || 'Failed to load blocked countries' }, { status: 500 });
  }
}

// ─── PUT /api/admin/shipping/blocked-countries ─────────────────────────────────
// Body { codes: string[], message: string }. Saves both (an empty list blocks nothing; an empty message = the default).
export async function PUT(req) {
  try {
    const session = await requirePermission('manage');
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    if (!body || !Array.isArray(body.codes) || body.codes.some(c => typeof c !== 'string')) {
      return NextResponse.json({ error: 'codes must be a list of ISO country codes' }, { status: 400 });
    }
    if (body.message != null && typeof body.message !== 'string') {
      return NextResponse.json({ error: 'message must be text' }, { status: 400 });
    }

    const codes = [...new Set(body.codes.map(c => c.trim().toUpperCase()).filter(Boolean))];
    const unknown = codes.filter(c => !COUNTRY_NAMES_BY_CODE[c]);
    if (unknown.length > 0) {
      return NextResponse.json({ error: `Unknown country code${unknown.length === 1 ? '' : 's'}: ${unknown.join(', ')}` }, { status: 400 });
    }
    const message = (body.message || '').trim();
    if (message.length > MAX_MESSAGE_LENGTH) {
      return NextResponse.json({ error: `The message can be at most ${MAX_MESSAGE_LENGTH} characters (it has ${message.length}).` }, { status: 400 });
    }

    const before = await readBlockedCountriesSettings(); // also connects to the database
    const updated = await SiteConfig.findOneAndUpdate(
      { key: 'main' },
      { $set: { 'commerce.blockedCountries': codes, 'commerce.blockedCountriesMessage': message } },
      { returnDocument: 'after', upsert: true }
    ).select('commerce.blockedCountries commerce.blockedCountriesMessage').lean();

    const saved = {
      codes: updated?.commerce?.blockedCountries || [],
      message: updated?.commerce?.blockedCountriesMessage || '',
    };

    const names = saved.codes.map(c => COUNTRY_NAMES_BY_CODE[c] || c);
    await logAction(req, session, 'UPDATE_BLOCKED_COUNTRIES', 'settings', {
      before,
      after: saved,
      message: names.length ? `Blocked countries: ${names.join(', ')}` : 'No countries blocked',
    });

    return NextResponse.json({ success: true, ...saved });
  } catch (error) {
    console.error('[/api/admin/shipping/blocked-countries PUT]', error);
    return NextResponse.json({ error: error.message || 'Failed to save blocked countries' }, { status: 500 });
  }
}
