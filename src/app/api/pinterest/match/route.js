import crypto from "crypto";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import Customer from "@/models/Customer";
import { checkRateLimit } from "@/lib/rateLimit";
import { BOT_PATTERN } from "@/lib/analyticsDimensions";
import { hashCustomerData, pinterestMatchFromRequest, pinterestRequestContext, splitName } from "@/lib/pinterestCapi";
import { COOKIE_MAX_AGE, MATCH_COOKIE, XID_COOKIE, serializeMatch } from "@/lib/pinterestCookies";

const CONTACT_FIELDS = ["email", "phone", "firstName", "lastName", "city", "state", "zip", "country"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function readContact(raw) {
  const contact = {};
  for (const field of CONTACT_FIELDS) {
    const value = raw?.[field];
    if (typeof value === "string" && value.trim()) contact[field] = value.trim().slice(0, 200);
  }
  if (contact.email && !EMAIL_RE.test(contact.email)) delete contact.email;
  if (contact.phone && contact.phone.replace(/\D/g, "").length < 7) delete contact.phone;
  return contact;
}

/**
 * Remembers who this shopper is for Pinterest, in this browser only: an id that stays the same between visits and the
 * details they typed or have on their account, kept as hashes in first-party cookies (src/lib/pinterestCookies.js).
 * Nothing is saved or sent anywhere here; the browser tag and the server events read the cookies.
 */
export async function POST(req) {
  if (BOT_PATTERN.test(req.headers.get("user-agent") || "")) return NextResponse.json({ ok: true });
  const rate = await checkRateLimit(req, { limit: 60, window: 60, keyPrefix: "PINTEREST_MATCH" });
  if (!rate.success) return NextResponse.json({ ok: false }, { status: 429 });

  const res = NextResponse.json({ ok: true });
  const { externalId, declined } = pinterestRequestContext(req);
  if (declined) {
    res.cookies.delete(XID_COOKIE);
    res.cookies.delete(MATCH_COOKIE);
    return res;
  }

  const body = await req.json().catch(() => null);
  const typed = hashCustomerData(readContact(body?.contact));

  let customer = null;
  const session = await getServerSession(authOptions).catch(() => null);
  if (session?.user?.id && !session.user.isStaff && !session.user.isAffiliate) {
    try {
      await dbConnect();
      customer = await Customer.findById(session.user.id).select("name email phone addresses").lean();
    } catch {
      // without the account, the details typed on the site still count
    }
  }

  let known = pinterestMatchFromRequest(req);
  let account = {};
  if (customer) {
    const address = customer.addresses?.find((a) => a?.isDefault) || customer.addresses?.[0] || {};
    account = hashCustomerData({
      email: customer.email, phone: customer.phone, ...splitName(customer.name),
      city: address.city, state: address.state, zip: address.zipCode, country: address.country,
    });
  }
  // Somebody else on the same device (another account, or another email): never mix two people's details.
  const email = typed.em || account.em;
  if (email && known.em && known.em !== email) known = {};

  const xid = customer ? String(customer._id) : externalId || crypto.randomUUID();
  const match = serializeMatch({ ...known, ...account, ...typed });
  const options = {
    path: "/",
    maxAge: COOKIE_MAX_AGE,
    sameSite: "lax",
    secure: (req.headers.get("x-forwarded-proto") || new URL(req.url).protocol).startsWith("https"),
  };
  res.cookies.set(XID_COOKIE, xid, options);
  if (match) res.cookies.set(MATCH_COOKIE, match, options);
  return res;
}
