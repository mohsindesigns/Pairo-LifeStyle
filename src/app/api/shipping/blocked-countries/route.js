import { NextResponse } from "next/server";
import { getBlockedCountries } from "@/lib/restrictedCountries-server";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * GET /api/shipping/blocked-countries
 * Public: the countries checkout refuses (ISO codes) and the message shown for them, from Settings > Shipping >
 * Blocked countries. The checkout page uses it for immediate feedback; the card payment step and order creation check
 * the same list on the server.
 */
export async function GET() {
  try {
    const { codes, message } = await getBlockedCountries();
    return NextResponse.json({ success: true, codes, message }, { headers: NO_STORE });
  } catch (error) {
    console.error("[/api/shipping/blocked-countries GET]", error);
    return NextResponse.json({ success: false, error: "Failed to load blocked countries" }, { status: 500, headers: NO_STORE });
  }
}
