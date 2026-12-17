import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { can } from '@/lib/rbac';
import dbConnect from '@/lib/db';
import SiteConfig from '@/models/SiteConfig';
import { getDhlSettings, publicDhlSettings, encryptDhlPassword } from '@/lib/dhl/client';
import { COUNTRIES } from '@/lib/countries';
import { hsCodeError } from '@/lib/customs';
import { taxNumberError, DHL_REGISTRATION_TYPES, MAX_REGISTRATION_NUMBERS } from '@/lib/dhl/payload';
import { pickupFormError, PICKUP_LOCATION_TYPES } from '@/lib/dhl/pickup';

const REGISTRATION_TYPE_CODES = new Set(DHL_REGISTRATION_TYPES.map((t) => t.code));

export const dynamic = 'force-dynamic';

const INCOTERMS = ['EXW', 'FCA', 'CPT', 'CIP', 'DPU', 'DAP', 'DDP', 'FAS', 'FOB', 'CFR', 'CIF'];
const COUNTRY_CODES = new Set(COUNTRIES.map((c) => c.code));
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// [field, label for messages, max length] of the shipping-from address text fields.
const SHIPPER_TEXT = [
  ['companyName', 'The ship-from company name', 100],
  ['fullName', 'The ship-from contact name', 100],
  ['phone', 'The ship-from phone number', 70],
  ['addressLine1', 'Ship-from address line 1', 45],
  ['addressLine2', 'Ship-from address line 2', 45],
  ['cityName', 'The ship-from city', 45],
  ['postalCode', 'The ship-from postal code', 12],
];

// [field, label for messages, min, max, unit] of the default package.
const PACKAGE_LIMITS = [
  ['weight', 'The default package weight', 0.001, 1000, 'kg'],
  ['length', 'The default package length', 1, 1000, 'cm'],
  ['width', 'The default package width', 1, 1000, 'cm'],
  ['height', 'The default package height', 1, 1000, 'cm'],
];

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

class InvalidField extends Error {}
const invalid = (message) => { throw new InvalidField(message); };
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const provided = (obj, key) => obj[key] !== undefined;

// A provided text field: strings trimmed, numbers as text, null as ''. Anything else is invalid.
function readText(value, message) {
  if (value === null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return invalid(message);
}

function text(value, label, max, emptyMessage = '') {
  const s = readText(value, `${label} must be text.`);
  if (emptyMessage && !s) invalid(emptyMessage);
  if (s.length > max) invalid(`${label} can be at most ${max} characters.`);
  return s;
}

function countryCode(value, message) {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!COUNTRY_CODES.has(code)) invalid(message);
  return code;
}

/** The dotted commerce.dhl.* paths to $set for the provided fields. Throws InvalidField on the first bad one. */
function buildDhlUpdate(body) {
  const set = {};

  if (provided(body, 'enabled')) {
    if (typeof body.enabled !== 'boolean') invalid('Turning DHL Express on or off needs true or false.');
    set['commerce.dhl.enabled'] = body.enabled;
  }

  if (provided(body, 'environment')) {
    const env = typeof body.environment === 'string' ? body.environment.trim().toLowerCase() : '';
    if (env !== 'test' && env !== 'production') invalid('The DHL environment must be Test or Live (production).');
    set['commerce.dhl.environment'] = env;
  }

  if (provided(body, 'username')) {
    set['commerce.dhl.username'] = text(body.username, 'The DHL API username', 100);
  }

  if (provided(body, 'accountNumber')) {
    const account = readText(body.accountNumber, 'The DHL account number must be text.').replace(/\s+/g, '');
    if (account && !/^\d{6,12}$/.test(account)) {
      invalid('The DHL account number must be 6 to 12 digits (it is usually 9), or left empty.');
    }
    set['commerce.dhl.accountNumber'] = account;
  }

  for (const [key, label, example] of [
    ['productCodeInternational', 'international', 'P for EXPRESS WORLDWIDE'],
    ['productCodeDomestic', 'domestic', 'N for DOMESTIC EXPRESS'],
  ]) {
    if (!provided(body, key)) continue;
    const code = typeof body[key] === 'string' ? body[key].trim().toUpperCase() : '';
    if (!/^[A-Z0-9]$/.test(code)) invalid(`The ${label} DHL product code must be a single letter or digit (for example ${example}).`);
    set[`commerce.dhl.${key}`] = code;
  }

  if (provided(body, 'incoterm')) {
    const term = typeof body.incoterm === 'string' ? body.incoterm.trim().toUpperCase() : '';
    if (!INCOTERMS.includes(term)) invalid(`The incoterm must be one of ${INCOTERMS.join(', ')}.`);
    set['commerce.dhl.incoterm'] = term;
  }

  if (provided(body, 'contentsDescription')) {
    set['commerce.dhl.contentsDescription'] = text(
      body.contentsDescription,
      'The contents description',
      70,
      'Describe what you ship in the contents description (for example Leather apparel).'
    );
  }

  if (provided(body, 'hsCode')) {
    // Same rule as a product's own HS code (src/lib/customs.js).
    const hsCode = readText(body.hsCode, 'The HS code must be text.').replace(/\s+/g, ' ');
    const problem = hsCodeError(hsCode);
    if (problem) invalid(problem);
    set['commerce.dhl.hsCode'] = hsCode;
  }

  if (provided(body, 'pickup')) {
    const p = body.pickup;
    if (!isObject(p)) invalid('The pickup details were sent in the wrong format.');
    const pickup = {
      readyTime: text(p.readyTime ?? '', 'The pickup ready time', 5),
      closeTime: text(p.closeTime ?? '', 'The closing time', 5),
      location: text(p.location ?? '', 'The pickup location', 80),
      locationType: text(p.locationType ?? 'business', 'The location type', 20),
      instructions: text(p.instructions ?? '', 'The note for the courier', 80),
    };
    const problem = pickupFormError(pickup);
    if (problem) invalid(problem);
    if (!PICKUP_LOCATION_TYPES.some((t) => t.code === pickup.locationType)) invalid('Choose the pickup location type from the list.');
    for (const [key, value] of Object.entries(pickup)) set[`commerce.dhl.pickup.${key}`] = value;
  }

  if (provided(body, 'manufacturerCountry')) {
    set['commerce.dhl.manufacturerCountry'] = countryCode(body.manufacturerCountry, 'Choose the country of manufacture from the list.');
  }

  if (provided(body, 'shipper')) {
    const shipper = body.shipper;
    if (!isObject(shipper)) invalid('The ship-from address was sent in the wrong format.');
    for (const [key, label, max] of SHIPPER_TEXT) {
      if (provided(shipper, key)) set[`commerce.dhl.shipper.${key}`] = text(shipper[key], label, max);
    }
    if (provided(shipper, 'email')) {
      const email = text(shipper.email, 'The ship-from email', 70);
      if (email && !EMAIL_RE.test(email)) invalid('Enter a valid ship-from email address, or leave it empty.');
      set['commerce.dhl.shipper.email'] = email;
    }
    if (provided(shipper, 'countryCode')) {
      set['commerce.dhl.shipper.countryCode'] = countryCode(shipper.countryCode, 'Choose the ship-from country from the list.');
    }
    if (provided(shipper, 'registrationNumbers')) {
      const rows = shipper.registrationNumbers;
      if (!Array.isArray(rows)) invalid('The tax numbers were sent in the wrong format.');
      if (rows.length > MAX_REGISTRATION_NUMBERS) invalid(`Add at most ${MAX_REGISTRATION_NUMBERS} tax numbers.`);
      const saved = [];
      rows.forEach((row, i) => {
        if (!isObject(row)) invalid('The tax numbers were sent in the wrong format.');
        const label = `Tax number ${i + 1}`;
        const number = text(row.number, label, 60);
        if (!number) return; // an empty row is simply not saved
        const typeCode = String(row.typeCode || '').toUpperCase();
        if (!REGISTRATION_TYPE_CODES.has(typeCode)) invalid(`${label}: choose its type from the list.`);
        const problem = taxNumberError(number, label);
        if (problem) invalid(problem);
        const issuerCountryCode = countryCode(row.issuerCountryCode, `${label}: choose the country that issued it.`);
        saved.push({ typeCode, number, issuerCountryCode });
      });
      set['commerce.dhl.shipper.registrationNumbers'] = saved;
    }
  }

  if (provided(body, 'defaultPackage')) {
    const pkg = body.defaultPackage;
    if (!isObject(pkg)) invalid('The default package was sent in the wrong format.');
    for (const [key, label, min, max, unit] of PACKAGE_LIMITS) {
      if (!provided(pkg, key)) continue;
      const raw = pkg[key];
      const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw.trim()) : NaN;
      if (!Number.isFinite(n) || n < min || n > max) invalid(`${label} must be between ${min} and ${max} ${unit}.`);
      set[`commerce.dhl.defaultPackage.${key}`] = n;
    }
  }

  // Password: empty or missing keeps the stored one; a new one replaces it (and wins over clearPassword).
  if (provided(body, 'clearPassword')) {
    if (typeof body.clearPassword !== 'boolean') invalid('Removing the saved DHL API password needs true or false.');
    if (body.clearPassword) set['commerce.dhl.passwordEnc'] = '';
  }
  if (provided(body, 'password') && body.password !== null) {
    if (typeof body.password !== 'string') invalid('The DHL API password must be text.');
    const password = body.password.trim();
    if (password.length > 200) invalid('The DHL API password can be at most 200 characters.');
    if (password) set['commerce.dhl.passwordEnc'] = encryptDhlPassword(password);
  }

  return set;
}

// ─── GET /api/admin/shipping/dhl ───────────────────────────────────────────────
export async function GET() {
  try {
    if (!await requirePermission('view')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json({ success: true, settings: publicDhlSettings(await getDhlSettings()) });
  } catch (error) {
    console.error('[/api/admin/shipping/dhl GET]', error);
    return NextResponse.json({ error: error.message || 'Failed to load the DHL Express settings' }, { status: 500 });
  }
}

// ─── PUT /api/admin/shipping/dhl ───────────────────────────────────────────────
export async function PUT(req) {
  try {
    if (!await requirePermission('manage')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let body;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'The DHL settings could not be read: send them as JSON.' }, { status: 400 });
    }
    if (!isObject(body)) {
      return NextResponse.json({ error: 'The DHL settings were sent in the wrong format.' }, { status: 400 });
    }

    let set;
    try {
      set = buildDhlUpdate(body);
    } catch (e) {
      if (e instanceof InvalidField) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }

    if (Object.keys(set).length > 0) {
      await dbConnect();
      await SiteConfig.findOneAndUpdate({ key: 'main' }, { $set: set }, { upsert: true });
    }

    return NextResponse.json({ success: true, settings: publicDhlSettings(await getDhlSettings()) });
  } catch (error) {
    console.error('[/api/admin/shipping/dhl PUT]', error);
    return NextResponse.json({ error: error.message || 'Failed to save the DHL Express settings' }, { status: 500 });
  }
}
