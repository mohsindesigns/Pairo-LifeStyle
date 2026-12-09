import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { can } from '@/lib/rbac';
import dbConnect from '@/lib/db';
import SiteConfig from '@/models/SiteConfig';
import { getDhlSettings, testDhlConnection } from '@/lib/dhl/client';

export const dynamic = 'force-dynamic';

// Calling DHL needs the write permission (settings.manage or settings.edit), not just settings.view.
async function requirePermission() {
  const session = await getServerSession(authOptions);
  if (!session || !session.user?.isStaff) {
    return null;
  }
  if (!can(session.user, 'settings.manage') && !can(session.user, 'settings.edit')) {
    return null;
  }
  return session;
}

// ─── POST /api/admin/shipping/dhl/test ─────────────────────────────────────────
// Checks the SAVED DHL settings against DHL and records the outcome in commerce.dhl.lastTest.
export async function POST() {
  try {
    if (!await requirePermission()) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { ok, steps, products } = await testDhlConnection(await getDhlSettings());
    const lastTest = {
      at: new Date(),
      ok: ok === true,
      message: (steps || []).map((s) => s.message).filter(Boolean).join(' '),
    };

    await dbConnect();
    await SiteConfig.findOneAndUpdate(
      { key: 'main' },
      { $set: { 'commerce.dhl.lastTest': lastTest } },
      { upsert: true }
    );

    return NextResponse.json({ success: true, ok: lastTest.ok, steps, products, lastTest });
  } catch (error) {
    console.error('[/api/admin/shipping/dhl/test POST]', error);
    return NextResponse.json({ error: error.message || 'Failed to test the DHL connection' }, { status: 500 });
  }
}
