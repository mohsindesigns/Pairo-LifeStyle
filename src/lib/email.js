import crypto from 'crypto';
import nodemailer from 'nodemailer';
import dbConnect from './db';
import Staff from '@/models/Staff';
import Role from '@/models/Role';
import { escapeHtml } from './sanitize';
import { formatTrackingNumber } from './orderTracking';
import { resolveEmailText } from './emailText';
import { orderTrackingPath } from './orderAccess';
import SiteConfig from '@/models/SiteConfig';
import { ARTWORK_SLOTS } from './customizationOptions';
import { M2M_FIELD_LABELS, M2M_LATER_NOTE } from './madeToMeasureFields';
import { fillPlaceholders, fillSubject, plainTextToParagraphs } from './referrals/text';
import { isCustomDesign } from './referrals/designs';
import { formatPrice, formatPriceFixed, normalizeCurrency } from './money';
import { getStoreCurrency } from './storeCurrency-server';

// Money in emails. USD keeps exactly the text these emails have always shown (each spot passes its old USD text);
// any other currency uses the shared helpers ("Rs 39,200"). An order's email uses the order's own currency
// (old orders saved without one are USD); everything else uses the store currency.
const isUsd = (currency) => normalizeCurrency(currency) === 'USD';
const orderCurrency = (order) => normalizeCurrency(order?.financials?.currency || 'USD');
function mailMoney(n, currency, usdText) { return isUsd(currency) ? usdText : formatPrice(n, currency); }
function mailMoneyFixed(n, currency, usdText) { return isUsd(currency) ? usdText : formatPriceFixed(n, currency); }

function getSmtpPassword(secretKey, region) {
  if (!secretKey) return '';
  const date = "11111111";
  const service = "ses";
  const terminal = "aws4_request";
  const message = "SendRawEmail";
  const version = 0x04;

  let signature = crypto.createHmac('sha256', "AWS4" + secretKey).update(date).digest();
  signature = crypto.createHmac('sha256', signature).update(region).digest();
  signature = crypto.createHmac('sha256', signature).update(service).digest();
  signature = crypto.createHmac('sha256', signature).update(terminal).digest();
  signature = crypto.createHmac('sha256', signature).update(message).digest();

  const signatureAndVersion = Buffer.alloc(signature.length + 1);
  signatureAndVersion.writeUInt8(version, 0);
  signature.copy(signatureAndVersion, 1);

  return signatureAndVersion.toString('base64');
}

function resolveSmtpConfig() {
  const emailUser = process.env.EMAIL_USER || '';
  const emailPass = process.env.EMAIL_PASS || '';
  const emailServer = process.env.EMAIL_SERVER || '';
  const emailPort = process.env.EMAIL_PORT ? parseInt(process.env.EMAIL_PORT) : undefined;

  // 1. If Brevo credentials are provided
  if (emailServer.includes('brevo') || emailUser.includes('brevo')) {
    return {
      host: emailServer || 'smtp-relay.brevo.com',
      port: emailPort || 587,
      secure: false,
      auth: { user: emailUser, pass: emailPass },
    };
  }

  // 2. If standard generic SMTP server is explicitly configured
  if (emailServer && emailUser && emailPass) {
    const port = emailPort || 587;
    return {
      host: emailServer,
      port,
      secure: port === 465,
      auth: { user: emailUser, pass: emailPass },
    };
  }

  // 3. If AWS SES is configured and user is an AWS key
  const awsKeyId = process.env.AWS_ACCESS_KEY_ID || (emailUser.startsWith('AKIA') ? emailUser : '');
  const awsSecret = process.env.AWS_SECRET_ACCESS_KEY;
  if (awsKeyId && awsSecret) {
    const host = process.env.AWS_SMTP_HOST || 'email-smtp.eu-north-1.amazonaws.com';
    const regionMatch = host.match(/email-smtp\.(.*?)\.amazonaws\.com/);
    const sesRegion = regionMatch ? regionMatch[1] : 'eu-north-1';
    const pass = getSmtpPassword(awsSecret, sesRegion);
    return {
      host,
      port: 465,
      secure: true,
      auth: { user: awsKeyId, pass },
    };
  }

  // 4. Fallback: Gmail or generic user & pass
  if (emailUser && emailPass) {
    const host = emailServer || (emailUser.includes('@gmail.com') ? 'smtp.gmail.com' : 'smtp-relay.brevo.com');
    const port = emailPort || (host === 'smtp.gmail.com' ? 465 : 587);
    return {
      host,
      port,
      secure: port === 465,
      auth: { user: emailUser, pass: emailPass },
    };
  }

  return null;
}

const smtpConfig = resolveSmtpConfig();

const transporter = nodemailer.createTransport({
  ...(smtpConfig || {
    host: 'smtp-relay.brevo.com',
    port: 587,
    secure: false,
  }),
  tls: {
    rejectUnauthorized: false,
  },
  connectionTimeout: 15000,
  greetingTimeout: 15000,
  socketTimeout: 20000,
});

/**
 * Robust RFC-compliant From address formatter
 */
export function getFromAddress(displayName = 'PAIRO Lifestyle') {
  const storeName = process.env.STORE_NAME || displayName;
  const rawFrom = (
    process.env.STORE_EMAIL ||
    process.env.FROM_EMAIL ||
    process.env.EMAIL_FROM ||
    (process.env.EMAIL_USER && process.env.EMAIL_USER.includes('@') ? process.env.EMAIL_USER : null) ||
    'support@pairolifestyle.com'
  ).trim();

  if (rawFrom.includes('<') && rawFrom.includes('>')) {
    return rawFrom;
  }

  const cleanEmail = rawFrom.replace(/[<>"']/g, '').trim();
  return `"${storeName}" <${cleanEmail}>`;
}

// ─── SHARED BRAND EMAIL DESIGN SYSTEM ─────────────────────────────────────────
// Every email the store sends (customer or admin facing) is built from these
// same pieces, so the look stays identical everywhere instead of each message
// having its own hand-built header/footer. Colors match the storefront's warm
// ink/cream palette rather than generic black-and-grey.

const BRAND = {
  ink: '#4A2E1D',
  paper: '#FFFFFF',
  pageBg: '#F3EFE7',
  surface: '#F6F2EA',
  border: '#E3DACB',
  muted: '#6F655B',
  faint: '#9C9388',
  danger: '#9A3B3B',
};

/** Raw SMTP send for the email-marketing pipeline (src/lib/marketing/mailer.js), which builds the whole message itself. */
export async function sendMarketingTransport({ from, to, subject, html, text, replyTo, headers, messageId }) {
  if (!isSmtpConfigured()) throw new Error('SMTP is not configured');
  return transporter.sendMail({ from: from || getFromAddress(), to, subject, html, text, replyTo, headers, messageId });
}

export function isSmtpConfigured() {
  return Boolean(smtpConfig?.auth?.user && smtpConfig?.auth?.pass);
}

/** Which mail server sends (never the credentials), for the Marketing settings screen. */
export function getSmtpInfo() {
  const configured = isSmtpConfigured();
  const host = configured ? String(smtpConfig.host || '') : null;
  const provider = !configured ? null
    : /amazonaws\.com$/i.test(host) ? 'Amazon SES'
      : /brevo|sendinblue/i.test(host) ? 'Brevo'
        : /gmail\.com$/i.test(host) ? 'Gmail'
          : 'SMTP';
  return { configured, host, port: configured ? Number(smtpConfig.port) || null : null, provider };
}

/**
 * Wraps a block of content in the standard branded email shell: dark header
 * with the store name, white content card, and a consistent footer. Every
 * send* function below builds its own `bodyHtml` and passes it in here.
 */
function emailShell({ eyebrow, heading, subheading, bodyHtml, preheader = '' }) {
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const storeUrl = (process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || 'https://pairolifestyle.com').replace(/\/$/, '');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${heading ? String(heading).replace(/<[^>]*>/g, '') : escapeHtml(storeName)}</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.pageBg};font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.pageBg};padding:40px 16px;">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:${BRAND.paper};border-radius:16px;overflow:hidden;border:1px solid ${BRAND.border};">
  <tr><td style="background:${BRAND.ink};padding:36px 40px;text-align:center;">
    <p style="margin:0 0 8px;color:rgba(255,255,255,0.55);font-size:10px;font-weight:700;letter-spacing:4px;text-transform:uppercase;">${escapeHtml(eyebrow || storeName)}</p>
    <h1 style="margin:0;color:#ffffff;font-size:21px;font-weight:700;letter-spacing:4px;text-transform:uppercase;">${escapeHtml(storeName)}</h1>
  </td></tr>
  <tr><td style="padding:44px 40px 36px;">
    ${heading ? `<h2 style="margin:0 0 14px;color:${BRAND.ink};font-size:21px;font-weight:700;letter-spacing:-0.3px;">${heading}</h2>` : ''}
    ${subheading ? `<p style="margin:0 0 28px;color:${BRAND.muted};font-size:14px;line-height:1.7;">${subheading}</p>` : ''}
    ${bodyHtml || ''}
  </td></tr>
  <tr><td style="background:${BRAND.surface};border-top:1px solid ${BRAND.border};padding:26px 40px;text-align:center;">
    <p style="margin:0;color:${BRAND.ink};font-size:10px;font-weight:700;letter-spacing:3px;text-transform:uppercase;">${escapeHtml(storeName)}</p>
    <p style="margin:8px 0 0;color:${BRAND.faint};font-size:11px;">&copy; ${new Date().getFullYear()} ${escapeHtml(storeName)} &middot; <a href="${storeUrl}" style="color:${BRAND.faint};text-decoration:underline;">${storeUrl.replace(/^https?:\/\//, '')}</a></p>
  </td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

// ─── Editable wording (Settings > Emails, src/lib/emailText.js) ────────────────
let savedTextCache = { at: 0, value: null };
/** The saved email wording, read at most once a minute; the defaults when it can't be read. */
async function savedEmailText() {
  if (savedTextCache.value && Date.now() - savedTextCache.at < 60_000) return savedTextCache.value;
  try {
    await dbConnect();
    const doc = await SiteConfig.findOne({ key: 'main' }).select('emailText').lean();
    savedTextCache = { at: Date.now(), value: doc?.emailText || {} };
  } catch {
    return savedTextCache.value || {};
  }
  return savedTextCache.value;
}
/** Settings > Emails just saved: the next email uses the new wording straight away. */
export function forgetSavedEmailText() { savedTextCache = { at: 0, value: null }; }
async function wording(key, vars) {
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  return resolveEmailText(await savedEmailText(), key, { store: storeName, ...vars });
}

/** A single brand-colored pill button, centered by default. */
function emailButton(url, label, { align = 'center', secondary = false } = {}) {
  const bg = secondary ? BRAND.paper : BRAND.ink;
  const color = secondary ? BRAND.ink : '#ffffff';
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:${align === 'center' ? '0 auto' : '0'};"><tr><td style="border-radius:999px;background:${bg};border:1px solid ${BRAND.ink};">
<a href="${url}" style="display:inline-block;padding:15px 38px;font-size:12px;font-weight:700;letter-spacing:2.5px;text-transform:uppercase;color:${color};text-decoration:none;">${escapeHtml(label)}</a>
</td></tr></table>`;
}

function buttonBlock(url, label, opts) {
  return `<div style="text-align:center;margin:30px 0;">${emailButton(url, label, opts)}</div>`;
}

/** A soft bordered card used for order details, specs, notes, credentials, etc. */
function emailPanel(innerHtml, { title, accentColor } = {}) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.surface};border:1px solid ${BRAND.border};border-radius:10px;margin:0 0 24px;${accentColor ? `border-left:4px solid ${accentColor};` : ''}">
<tr><td style="padding:20px 22px;">
${title ? `<p style="margin:0 0 12px;color:${BRAND.ink};font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;">${escapeHtml(title)}</p>` : ''}
${innerHtml}
</td></tr></table>`;
}

/** One label/value row for the field tables used inside panels. `value` may contain trusted HTML. */
function fieldRow(label, value) {
  if (value === undefined || value === null || value === '') return '';
  return `<tr><td style="padding:6px 0;color:${BRAND.muted};font-size:13px;width:38%;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:6px 0;color:${BRAND.ink};font-size:13px;font-weight:600;">${value}</td></tr>`;
}

function fieldTable(rowsHtml) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${rowsHtml}</table>`;
}

/**
 * Looks up the admin notification address: ADMIN_EMAIL env var, falling back
 * to whichever staff account holds the super-admin role.
 */
async function resolveAdminEmail(label) {
  let adminEmail = process.env.ADMIN_EMAIL;
  if (!adminEmail) {
    try {
      await dbConnect();
      const superAdminRole = await Role.findOne({ slug: 'super-admin' });
      if (superAdminRole) {
        const superAdmin = await Staff.findOne({ roleId: superAdminRole._id, status: 'Active', isDeleted: { $ne: true } });
        if (superAdmin) adminEmail = superAdmin.email;
      }
    } catch (e) {
      console.error('Failed to fetch super admin for email fallback:', e.message);
    }
  }
  if (!adminEmail) {
    console.warn(`[Email] ADMIN_EMAIL and Super Admin not found — skipping ${label}.`);
  }
  return adminEmail;
}

// ─── SIGN-UP FORMS (Email Marketing › Sign-up forms) ───────────────────────────────────────────

/** Double opt-in: asks someone who signed up through a sign-up form to confirm their address. */
export async function sendSignupConfirmEmail({ to, confirmUrl, formName }) {
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const html = emailShell({
    eyebrow: 'Newsletter',
    heading: 'Confirm your subscription',
    subheading: 'One click and you are on the list.',
    bodyHtml: `
      <p style="margin:0 0 16px;color:${BRAND.muted};font-size:14px;line-height:1.7;">You signed up for emails from ${escapeHtml(storeName)}${formName ? ` (${escapeHtml(formName)})` : ''}. Please confirm it was you:</p>
      ${buttonBlock(confirmUrl, 'Confirm my subscription')}
      <p style="margin:0;color:${BRAND.faint};font-size:12px;line-height:1.6;border-top:1px solid ${BRAND.border};padding-top:24px;">
        This link works for 7 days. If you did not sign up, ignore this email and you will not hear from us.
      </p>
    `,
    preheader: 'Confirm your email to start receiving our news and offers.',
  });
  return dispatchEmail({ to, subject: `Confirm your subscription to ${storeName}`, html, from: getFromAddress(storeName), label: 'Sign-up confirmation' });
}

/** "Notify team" on a sign-up form: tells the given address someone signed up. */
export async function sendSignupTeamNotification({ to, formName, email, firstName, phone, rewardCode }) {
  const rows = [
    fieldRow('Form', escapeHtml(formName || '')),
    fieldRow('Email', escapeHtml(email || '')),
    firstName ? fieldRow('First name', escapeHtml(firstName)) : '',
    phone ? fieldRow('Phone', escapeHtml(phone)) : '',
    rewardCode ? fieldRow('Reward code', escapeHtml(rewardCode)) : '',
  ].join('');
  const html = emailShell({
    eyebrow: 'Admin Notification',
    heading: 'New sign-up',
    subheading: `Someone joined through “${escapeHtml(formName || 'a sign-up form')}”.`,
    bodyHtml: fieldTable(rows),
  });
  return dispatchEmail({ to, subject: `New sign-up: ${email}`, html, label: 'Sign-up team notification' });
}

/**
 * Single send path for every email in this file: simulates (logs only) when
 * no SMTP provider is configured, otherwise sends and logs the result the
 * same way everywhere. `critical: true` rethrows on failure, matching the
 * functions that previously threw so callers can react to a hard failure.
 */
async function dispatchEmail({ to, subject, html, from, label, critical = false, mailOptions = {} }) {
  if (!to) {
    console.warn(`[Email] ${label}: no recipient address — skipped.`);
    return null;
  }
  if (!isSmtpConfigured()) {
    console.log(`[Email Simulation] ${label} → ${to}`);
    return null;
  }
  try {
    const info = await transporter.sendMail({ from: from || getFromAddress(), to, subject, html, ...mailOptions });
    console.log(`[Email] ✅ ${label} sent to ${to} | MsgID: ${info.messageId}`);
    return info;
  } catch (err) {
    console.error(`[Email] ❌ Failed to send ${label}:`, err.message);
    if (critical) throw err;
    return null;
  }
}

// ─── ACCOUNT EMAILS ────────────────────────────────────────────────────────────

/**
 * Send Email Verification to New Customer
 */
export async function sendEmailVerification(toEmail, name, verificationUrl) {
  const firstName = name?.split(' ')[0] || 'there';
  const w = await wording('verification', { name: firstName });
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';

  const html = emailShell({
    eyebrow: 'Lifestyle Collection',
    heading: w.heading,
    subheading: w.intro,
    bodyHtml: `
      ${buttonBlock(verificationUrl, 'Verify Email Address')}
      <p style="margin:0;color:${BRAND.faint};font-size:12px;line-height:1.6;border-top:1px solid ${BRAND.border};padding-top:24px;">
        This link expires in <strong>24 hours</strong>. If you did not create an account at ${escapeHtml(storeName)}, you can safely ignore this email.
      </p>
      <p style="margin:12px 0 0;color:${BRAND.faint};font-size:11px;word-break:break-all;">${verificationUrl}</p>
    `,
    preheader: 'Verify your email to activate your account.',
  });

  await dispatchEmail({
    to: toEmail,
    subject: w.subject,
    html,
    from: getFromAddress(storeName),
    label: 'Verification email',
    critical: true,
  });
}

/**
 * Send Email Verification to New Affiliate Applicant
 */
export async function sendAffiliateEmailVerification(toEmail, name, verificationUrl) {
  const firstName = name?.split(' ')[0] || 'there';

  const html = emailShell({
    eyebrow: 'Affiliate Partners',
    heading: 'Verify Your Email',
    subheading: `Hi ${escapeHtml(firstName)}, thank you for applying to the PAIRO Affiliate Program. Please verify your email address to submit your application for review.`,
    bodyHtml: `
      ${buttonBlock(verificationUrl, 'Verify Email Address')}
      <p style="margin:0;color:${BRAND.faint};font-size:12px;line-height:1.6;border-top:1px solid ${BRAND.border};padding-top:24px;">
        This link expires in <strong>24 hours</strong>. If you did not apply for the Pairo Affiliate Program, you can safely ignore this email.
      </p>
      <p style="margin:12px 0 0;color:${BRAND.faint};font-size:11px;word-break:break-all;">${verificationUrl}</p>
    `,
    preheader: 'Verify your email to submit your affiliate application.',
  });

  await dispatchEmail({
    to: toEmail,
    subject: 'Verify your email — PAIRO Affiliates',
    html,
    from: getFromAddress('PAIRO Affiliates'),
    label: 'Affiliate verification email',
    critical: true,
  });
}

/**
 * Send Password Reset Email to Customer
 */
export async function sendCustomerPasswordReset(toEmail, name, resetUrl) {
  const firstName = name?.split(' ')[0] || 'there';
  const w = await wording('passwordReset', { name: firstName });

  const html = emailShell({
    eyebrow: 'Lifestyle Collection',
    heading: w.heading,
    subheading: w.intro,
    bodyHtml: `
      ${buttonBlock(resetUrl, 'Reset Password')}
      <p style="margin:0;color:${BRAND.faint};font-size:12px;line-height:1.6;border-top:1px solid ${BRAND.border};padding-top:24px;">
        If you did not request a password reset, you can safely ignore this email — your password will remain unchanged.
      </p>
      <p style="margin:12px 0 0;color:${BRAND.faint};font-size:11px;word-break:break-all;">${resetUrl}</p>
    `,
    preheader: 'Reset your PAIRO account password.',
  });

  await dispatchEmail({
    to: toEmail,
    subject: w.subject,
    html,
    from: getFromAddress('PAIRO Lifestyle'),
    label: 'Customer password reset',
    critical: true,
  });
}

/**
 * Send Affiliate Password Reset Email
 */
export async function sendAffiliatePasswordReset(toEmail, name, resetUrl) {
  const firstName = name?.split(' ')[0] || 'Partner';

  const html = emailShell({
    eyebrow: 'Partner Portal',
    heading: 'Reset Your Password',
    subheading: `Hi ${escapeHtml(firstName)}, we received a request to reset the password for your PAIRO Partner account. This link expires in <strong>1 hour</strong>.`,
    bodyHtml: `
      ${buttonBlock(resetUrl, 'Reset Password')}
      <p style="margin:0;color:${BRAND.faint};font-size:12px;line-height:1.6;border-top:1px solid ${BRAND.border};padding-top:24px;">
        If you did not request a password reset, please ignore this email — your account is safe. For security, do not share this link with anyone.
      </p>
    `,
    preheader: 'Reset your PAIRO Partner account password.',
  });

  await dispatchEmail({
    to: toEmail,
    subject: 'Reset Your PAIRO Partner Password',
    html,
    from: getFromAddress('PAIRO Partners'),
    label: 'Affiliate password reset',
    critical: true,
  });
}

// ─── ORDER EMAILS ──────────────────────────────────────────────────────────────

/**
 * Send Order Confirmation Email to Customer
 */
export async function sendOrderConfirmation(order) {
  const currency = orderCurrency(order);
  const w = await wording('orderConfirmation', { name: order.shippingAddress?.fullName?.split(' ')[0] || 'there', orderNumber: order.orderNumber });
  const itemsRows = (order.items || []).map((item) => `
    <tr>
      <td style="padding:12px 10px;border-bottom:1px solid ${BRAND.border};">
        <strong style="color:${BRAND.ink};">${escapeHtml(item.name || '')}</strong><br/>
        <span style="color:${BRAND.muted};font-size:12px;">${escapeHtml(item.selectedVariant?.title || '')}</span>
        ${item.madeToMeasure?.enabled ? `<br/><span style="color:${BRAND.ink};font-size:12px;font-weight:700;">Made to Measure</span>${customizationArtworkHtml({ artwork: item.madeToMeasure.artwork }, emailStoreUrl(), { showNone: false })}` : ''}
      </td>
      <td style="padding:12px 10px;border-bottom:1px solid ${BRAND.border};text-align:center;color:${BRAND.ink};">${item.quantity}</td>
      <td style="padding:12px 10px;border-bottom:1px solid ${BRAND.border};text-align:right;color:${BRAND.ink};font-weight:700;">${mailMoney((item.priceAtPurchase || 0) * (item.quantity || 1), currency, `$${((item.priceAtPurchase || 0) * (item.quantity || 1)).toLocaleString()}`)}</td>
    </tr>`).join('');

  const itemsTable = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;margin-bottom:8px;">
      <thead><tr style="background:${BRAND.surface};">
        <th style="text-align:left;padding:10px;font-size:10px;text-transform:uppercase;letter-spacing:1px;color:${BRAND.muted};">Product</th>
        <th style="padding:10px;font-size:10px;text-transform:uppercase;letter-spacing:1px;color:${BRAND.muted};">Qty</th>
        <th style="text-align:right;padding:10px;font-size:10px;text-transform:uppercase;letter-spacing:1px;color:${BRAND.muted};">Total</th>
      </tr></thead>
      <tbody>${itemsRows}</tbody>
      <tfoot><tr>
        <td colspan="2" style="padding:16px 10px;text-align:right;font-weight:700;color:${BRAND.ink};border-top:2px solid ${BRAND.ink};">${order.payment?.status === "Paid" ? "Total Paid" : "Total Due"}</td>
        <td style="padding:16px 10px;text-align:right;font-weight:800;color:${BRAND.ink};border-top:2px solid ${BRAND.ink};">${mailMoney(order.financials?.total || 0, currency, Number(order.financials?.total || 0).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 }))}</td>
      </tr></tfoot>
    </table>`;

  const accountSectionHtml = order.guestAccount?.created && order.guestAccount?.temporaryPassword
    ? emailPanel(`
        <p style="margin:0 0 14px;color:${BRAND.muted};font-size:13px;line-height:1.6;">Thank you for your order! We created your customer account so you can track orders, view your order history, save addresses, and checkout faster next time.</p>
        ${fieldTable(
          fieldRow('Login Email', escapeHtml(order.guestAccount.loginEmail || order.customer?.email || '')) +
          fieldRow('Temporary Password', `<span style="font-family:monospace;background:${BRAND.paper};border:1px solid ${BRAND.border};padding:3px 8px;border-radius:4px;">${escapeHtml(order.guestAccount.temporaryPassword)}</span>`)
        )}
        <div style="margin-top:14px;">${emailButton(order.guestAccount.loginUrl || 'https://pairolifestyle.com/login', 'Log In To Your Account', { align: 'left' })}</div>
      `, { title: 'Your Customer Account Has Been Created' })
    : '';

  const shippingHtml = emailPanel(`
    <p style="margin:0;font-size:14px;line-height:1.8;color:${BRAND.ink};">
      ${escapeHtml(order.shippingAddress?.fullName || '')}<br/>
      ${escapeHtml(order.shippingAddress?.street || '')}<br/>
      ${escapeHtml(order.shippingAddress?.city || '')}${order.shippingAddress?.zip ? `, ${escapeHtml(order.shippingAddress.zip)}` : ''}<br/>
      ${escapeHtml(order.shippingAddress?.country || '')}
    </p>
  `, { title: 'Shipping To', accentColor: BRAND.ink });

  const html = emailShell({
    eyebrow: 'Order Confirmed',
    heading: w.heading,
    subheading: w.intro,
    bodyHtml: `${itemsTable}<div style="margin-top:28px;">${accountSectionHtml}${shippingHtml}</div>`,
    preheader: `Your order #${order.orderNumber} has been confirmed.`,
  });

  await dispatchEmail({
    to: order.customer?.email,
    subject: w.subject,
    html,
    from: getFromAddress('PAIRO Store'),
    label: `Order confirmation (#${order.orderNumber})`,
    critical: true,
  });
}

/**
 * Send Admin Notification for New Order
 */
export async function sendAdminOrderNotification(order) {
  if (!isSmtpConfigured()) {
    console.log(`[Email Simulation] Admin notified of Order ${order.orderNumber}`);
    return;
  }

  const adminEmail = await resolveAdminEmail(`order notification #${order.orderNumber}`);
  if (!adminEmail) return;

  const dashboardUrl = `${process.env.NEXTAUTH_URL || 'https://pairolifestyle.com'}/admin/orders/${order._id}`;
  const currency = orderCurrency(order);
  const totalText = mailMoney(order.financials?.total || 0, currency, `$${(order.financials?.total || 0).toLocaleString()}`);
  const html = emailShell({
    eyebrow: 'Admin Notification',
    heading: 'New Order Received',
    subheading: `Order <strong>#${escapeHtml(order.orderNumber)}</strong> has just been placed.`,
    bodyHtml: `
      ${emailPanel(fieldTable(
        fieldRow('Order Number', `#${escapeHtml(order.orderNumber)}`) +
        fieldRow('Customer', escapeHtml(order.shippingAddress?.fullName || 'N/A')) +
        fieldRow('Email', escapeHtml(order.customer?.email || 'N/A')) +
        fieldRow('Items', String((order.items || []).length)) +
        fieldRow('Total', `<span style="font-size:16px;font-weight:800;">${totalText}</span>`)
      ))}
      ${(order.items || []).filter((it) => it.madeToMeasure?.enabled).map((it) => madeToMeasureEmailPanel(it, emailStoreUrl())).join('')}
      ${buttonBlock(dashboardUrl, 'View Order In Dashboard')}
    `,
  });

  await dispatchEmail({
    to: adminEmail,
    subject: `New Order: #${order.orderNumber} — ${totalText}`,
    html,
    from: getFromAddress('PAIRO System'),
    label: `Admin order notification (#${order.orderNumber})`,
  });
}

/**
 * Send a reply to a customer submission (CRM / contact form thread)
 */
export async function sendSubmissionReply(toEmail, subject, message, customerName) {
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const html = emailShell({
    eyebrow: 'Concierge',
    heading: 'A Message From Our Team',
    bodyHtml: `
      <p style="margin:0 0 20px;color:${BRAND.muted};font-size:14px;">Dear ${escapeHtml(customerName || 'Customer')},</p>
      <div style="font-size:15px;color:${BRAND.ink};line-height:1.8;white-space:pre-wrap;">${escapeHtml(message)}</div>
      <div style="margin-top:36px;padding-top:20px;border-top:1px solid ${BRAND.border};">
        <p style="margin:0;color:${BRAND.muted};font-size:13px;">Kind regards,</p>
        <p style="margin:4px 0 0;color:${BRAND.ink};font-size:14px;font-weight:700;">The ${escapeHtml(storeName)} Team</p>
      </div>
    `,
    preheader: (message || '').slice(0, 120),
  });

  await dispatchEmail({ to: toEmail, subject, html, from: getFromAddress('PAIRO Support'), label: 'CRM reply' });
}

// ─── AFFILIATE EMAILS ──────────────────────────────────────────────────────────

/**
 * Send Affiliate Application Received email
 */
export async function sendAffiliateApplicationReceived(toEmail, affiliateName) {
  const html = emailShell({
    eyebrow: 'Affiliate Partners',
    heading: 'Application Received',
    bodyHtml: `
      <p style="margin:0 0 16px;color:${BRAND.muted};font-size:14px;">Hi ${escapeHtml(affiliateName)},</p>
      <p style="margin:0 0 14px;color:${BRAND.ink};font-size:15px;line-height:1.7;">Thank you for applying to the Pairo Affiliate Program. We have received your application and identity documents.</p>
      <p style="margin:0;color:${BRAND.ink};font-size:15px;line-height:1.7;">Our review team is auditing your details. You will receive an email update with your login credentials as soon as your account is approved.</p>
      <div style="margin-top:36px;padding-top:20px;border-top:1px solid ${BRAND.border};">
        <p style="margin:0;color:${BRAND.muted};font-size:13px;">Kind regards,</p>
        <p style="margin:4px 0 0;color:${BRAND.ink};font-size:14px;font-weight:700;">The Pairo Team</p>
      </div>
    `,
  });

  await dispatchEmail({ to: toEmail, subject: 'Affiliate Application Received — Pairo Lifestyle', html, from: getFromAddress('PAIRO Affiliates'), label: 'Affiliate application received' });
}

/**
 * Send Affiliate Application Approved email
 */
export async function sendAffiliateApplicationApproved(toEmail, affiliateName, referralCode, tempPassword, commissionType = 'Percentage', commissionRate = 5) {
  const currency = await getStoreCurrency();
  const loginUrl = `${process.env.NEXTAUTH_URL || 'https://pairolifestyle.com'}/affiliate-login`;

  const html = emailShell({
    eyebrow: 'Affiliate Partners',
    heading: 'Your Application Has Been Approved',
    bodyHtml: `
      <p style="margin:0 0 16px;color:${BRAND.muted};font-size:14px;">Dear ${escapeHtml(affiliateName)},</p>
      <p style="margin:0 0 20px;color:${BRAND.ink};font-size:15px;line-height:1.7;">Congratulations! You can now log in to your dedicated Affiliate Portal to start generating links, tracking conversions, and viewing commissions.</p>
      ${emailPanel(fieldTable(
        fieldRow('Portal Login URL', `<a href="${loginUrl}" style="color:${BRAND.ink};">${loginUrl}</a>`) +
        fieldRow('Login Email', escapeHtml(toEmail)) +
        fieldRow('Temporary Password', `<span style="font-family:monospace;background:${BRAND.paper};border:1px solid ${BRAND.border};padding:3px 8px;border-radius:4px;">${escapeHtml(tempPassword)}</span>`) +
        fieldRow('Referral Code', escapeHtml(referralCode)) +
        fieldRow('Commission Rate', commissionType === 'Fixed' ? `${mailMoney(commissionRate, currency, `$${commissionRate}`)} fixed per product sold` : `${commissionRate}% on all delivered orders`)
      ), { title: 'Your Account Details' })}
      <div style="padding-top:20px;border-top:1px solid ${BRAND.border};">
        <p style="margin:0;color:${BRAND.muted};font-size:13px;">Kind regards,</p>
        <p style="margin:4px 0 0;color:${BRAND.ink};font-size:14px;font-weight:700;">The Pairo Team</p>
      </div>
    `,
  });

  await dispatchEmail({ to: toEmail, subject: 'Affiliate Account Approved! — Pairo Lifestyle', html, from: getFromAddress('PAIRO Affiliates'), label: 'Affiliate application approved' });
}

/**
 * Send Affiliate Application Rejected email
 */
export async function sendAffiliateApplicationRejected(toEmail, affiliateName, reason) {
  const html = emailShell({
    eyebrow: 'Affiliate Partners',
    heading: 'Application Update',
    bodyHtml: `
      <p style="margin:0 0 16px;color:${BRAND.muted};font-size:14px;">Dear ${escapeHtml(affiliateName)},</p>
      <p style="margin:0 0 14px;color:${BRAND.ink};font-size:15px;line-height:1.7;">Thank you for your interest in the Pairo Affiliate Program.</p>
      <p style="margin:0 0 ${reason ? '20px' : '0'};color:${BRAND.ink};font-size:15px;line-height:1.7;">After reviewing your application details and marketing channels, we regret to inform you that we are unable to accept your application at this time.</p>
      ${reason ? emailPanel(`<p style="margin:0;color:${BRAND.danger};font-size:14px;line-height:1.6;"><strong>Review notes:</strong> ${escapeHtml(reason)}</p>`, { accentColor: BRAND.danger }) : ''}
      <div style="padding-top:20px;border-top:1px solid ${BRAND.border};">
        <p style="margin:0;color:${BRAND.muted};font-size:13px;">Kind regards,</p>
        <p style="margin:4px 0 0;color:${BRAND.ink};font-size:14px;font-weight:700;">The Pairo Team</p>
      </div>
    `,
  });

  await dispatchEmail({ to: toEmail, subject: 'Affiliate Application Update — Pairo Lifestyle', html, from: getFromAddress('PAIRO Affiliates'), label: 'Affiliate application rejected' });
}

/**
 * Send Affiliate Payout Update email
 */
export async function sendAffiliatePayoutUpdate(toEmail, affiliateName, amount, status, notes) {
  const currency = await getStoreCurrency();
  const html = emailShell({
    eyebrow: 'Affiliate Partners',
    heading: 'Payout Update',
    bodyHtml: `
      <p style="margin:0 0 16px;color:${BRAND.muted};font-size:14px;">Dear ${escapeHtml(affiliateName)},</p>
      <p style="margin:0 0 8px;color:${BRAND.ink};font-size:15px;line-height:1.7;">This is an update regarding your affiliate payout request of <strong>${mailMoney(Number(amount), currency, `$${Number(amount).toLocaleString()}`)}</strong>.</p>
      <p style="margin:0 0 ${notes ? '20px' : '0'};color:${BRAND.ink};font-size:15px;">Status: <strong style="text-transform:uppercase;">${escapeHtml(status)}</strong></p>
      ${notes ? emailPanel(`<p style="margin:0;color:${BRAND.ink};font-size:14px;line-height:1.6;"><strong>Notes:</strong> ${escapeHtml(notes)}</p>`) : ''}
      <div style="padding-top:20px;border-top:1px solid ${BRAND.border};">
        <p style="margin:0;color:${BRAND.muted};font-size:13px;">Kind regards,</p>
        <p style="margin:4px 0 0;color:${BRAND.ink};font-size:14px;font-weight:700;">The Pairo Team</p>
      </div>
    `,
  });

  await dispatchEmail({ to: toEmail, subject: `Affiliate Payout Update: ${mailMoney(Number(amount), currency, `$${amount}`)} — Pairo Lifestyle`, html, from: getFromAddress('PAIRO Affiliates'), label: 'Affiliate payout update' });
}

// ─── CUSTOM ORDER EMAILS ───────────────────────────────────────────────────────

/**
 * Send Custom Order / Bespoke Design Request Confirmation Email to Customer
 */
const emailStoreUrl = () => (process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || 'https://pairolifestyle.com').replace(/\/$/, '');
const EMAIL_IMAGE_FILE = /\.(png|jpe?g|webp|gif)(\?|#|$)/i;

/** Staff email panel for a Made to Measure line: every measurement ("None" when empty), fitting notes and artwork pictures. */
export function madeToMeasureEmailPanel(item, storeUrl) {
  const m = item.madeToMeasure || {};
  const unit = m.unit === 'cm' ? 'cm' : 'in';
  const none = `<span style="color:${BRAND.faint};font-weight:400;">None</span>`;
  const later = m.measurementsLater || String(m.notes || '').startsWith(M2M_LATER_NOTE);
  const notes = String(m.notes || '').replace(M2M_LATER_NOTE, '').trim();
  const rows = fieldRow('Unit', m.unit === 'cm' ? 'Centimetres' : 'Inches')
    + (later ? fieldRow('Measurements', 'Customer will send them later') : '')
    + M2M_FIELD_LABELS.map((f) => {
      const v = String(m.measurements?.[f.key] ?? '').trim();
      const u = f.weight ? (unit === 'cm' ? 'kg' : 'lb') : unit;
      return fieldRow(f.label, v ? `${escapeHtml(v)} ${u}` : none);
    }).join('')
    + fieldRow('Fitting Notes', notes ? `<span style="white-space:pre-wrap;">${escapeHtml(notes)}</span>` : none);
  const art = customizationArtworkHtml({ artwork: m.artwork }, storeUrl, { showNone: true });
  return emailPanel(
    fieldTable(rows) + `<div style="margin-top:14px;padding-top:14px;border-top:1px dashed ${BRAND.border};"><p style="margin:0 0 10px;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:${BRAND.muted};">Artwork / Logos</p>${art}</div>`,
    { title: `Made to Measure - ${item.name || 'Item'}` }
  );
}

/** Customize Product options as field rows. `showNone` lists every option ("None" when not chosen, for staff). */
export function customizationSpecRows(c = {}, { showNone }) {
  const none = `<span style="color:${BRAND.faint};font-weight:400;">None</span>`;
  const chosen = (v) => v && v !== 'None';
  const val = (v, note) => (chosen(v) ? escapeHtml(v) + (note ? ` <span style="color:${BRAND.muted};font-weight:400;">(${escapeHtml(note)})</span>` : '') : none);
  const fur = c.fur || {};
  const furChosen = chosen(fur.type);
  const rows = [
    ['Leather Color', c.leatherColor, val(c.leatherColor, c.leatherColorNote)],
    ['Leather Type', c.leatherType, val(c.leatherType, c.leatherTypeNote)],
    ['Inner Lining', c.innerLining, val(c.innerLining, c.innerLiningNote)],
    ['Hardware', c.hardwareColor, val(c.hardwareColor, c.hardwareColorNote)],
    ['Fur Type', fur.type, val(fur.type, fur.typeNote)],
    ['Fur Color', furChosen && fur.color, furChosen && fur.color ? escapeHtml(fur.color) : none],
    ['Fur Placement', furChosen && fur.placement?.length, furChosen && fur.placement?.length ? escapeHtml(fur.placement.join(', ')) : none],
    ['Fur Density', furChosen && fur.density, furChosen && fur.density ? escapeHtml(fur.density) : none],
    ['Removable Fur', furChosen && (fur.removable === true || fur.removable === false), furChosen && fur.removable === true ? 'Yes' : furChosen && fur.removable === false ? 'No' : none],
  ];
  return rows
    .filter(([, raw]) => showNone || (raw && raw !== 'None'))
    .map(([label, , html]) => fieldRow(label, html))
    .join('');
}

/** Uploaded artwork as small pictures (other files as a labelled link). `showNone` also lists the empty spots. */
export function customizationArtworkHtml(c = {}, storeUrl, { showNone }) {
  const slots = ARTWORK_SLOTS.map((s) => ({ ...s, art: c.artwork?.[s.key] }));
  const uploaded = slots.filter((s) => s.art?.url);
  const empty = slots.filter((s) => !s.art?.url);
  if (!uploaded.length && !showNone) return '';
  const cells = uploaded.map(({ label, art }) => {
    const url = emailImageUrl(art.url, storeUrl);
    const name = escapeHtml(art.name || 'File');
    const isImg = EMAIL_IMAGE_FILE.test(art.name || '') || EMAIL_IMAGE_FILE.test(art.url || '');
    const thumb = isImg && url
      ? `<a href="${url}" style="text-decoration:none;"><img src="${url}" width="96" height="96" alt="${escapeHtml(label)} artwork" style="display:block;width:96px;height:96px;object-fit:contain;background:#ffffff;border:1px solid ${BRAND.border};border-radius:6px;" /></a>`
      : `<a href="${url}" style="display:block;width:96px;height:96px;line-height:96px;text-align:center;background:#ffffff;border:1px solid ${BRAND.border};border-radius:6px;color:${BRAND.ink};font-size:12px;font-weight:700;text-decoration:none;">${escapeHtml((String(art.name || '').split('.').pop() || 'FILE').toUpperCase())}</a>`;
    return `<td valign="top" style="padding:0 12px 12px 0;width:96px;">${thumb}<p style="margin:6px 0 0;font-size:12px;font-weight:700;color:${BRAND.ink};">${escapeHtml(label)}</p><p style="margin:2px 0 0;font-size:11px;color:${BRAND.muted};word-break:break-all;">${name}</p>${art.note ? `<p style="margin:2px 0 0;font-size:11px;color:${BRAND.muted};">${escapeHtml(art.note)}</p>` : ''}</td>`;
  });
  // Three pictures per row keeps it readable on phones.
  const rowsHtml = [];
  for (let i = 0; i < cells.length; i += 3) rowsHtml.push(`<tr>${cells.slice(i, i + 3).join('')}</tr>`);
  const grid = cells.length ? `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${rowsHtml.join('')}</table>` : '';
  const emptyLine = showNone
    ? `<p style="margin:${cells.length ? '4px' : '0'} 0 0;font-size:13px;color:${BRAND.muted};">${uploaded.length ? 'Not uploaded' : 'No artwork uploaded'}${empty.length && uploaded.length ? `: ${empty.map((s) => escapeHtml(s.label)).join(', ')}` : ''}</p>`
    : '';
  if (!showNone) {
    return `<div style="margin-top:12px;padding-top:12px;border-top:1px dashed ${BRAND.border};"><p style="margin:0 0 10px;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:${BRAND.muted};">Uploaded Artwork</p>${grid}</div>`;
  }
  return grid + (empty.length ? emptyLine : '');
}

export async function sendCustomOrderConfirmation(order) {
  const item = order.items?.[0] || {};
  const w = await wording('customOrderConfirmation', {
    name: order.shippingAddress?.fullName?.split(' ')[0] || 'there',
    orderNumber: order.orderNumber,
    product: item.name || '',
    date: new Date(order.createdAt).toLocaleDateString(),
  });
  const c = item.customization || {};

  const storeUrl = emailStoreUrl();
  const rows = [customizationSpecRows(c, { showNone: false })];
  const artworkHtml = customizationArtworkHtml(c, storeUrl, { showNone: false });

  const notesHtml = order.customerNote
    ? `<p style="margin:12px 0 0;padding-top:12px;border-top:1px dashed ${BRAND.border};font-size:13px;color:${BRAND.ink};"><strong>Additional Notes:</strong> <em>${escapeHtml(order.customerNote)}</em></p>`
    : '';

  const html = emailShell({
    eyebrow: 'Bespoke Design Service',
    heading: w.heading,
    subheading: w.intro,
    bodyHtml: `
      ${emailPanel(fieldTable(rows.join('')) + artworkHtml + notesHtml, { title: 'Your Custom Selections' })}
      <p style="margin:0;color:${BRAND.muted};font-size:14px;line-height:1.7;">Our master artisans and design team are already reviewing your customization. We will contact you via email or phone shortly to discuss pricing, options, and timeline.</p>
    `,
    preheader: `Request #${order.orderNumber} received.`,
  });

  await dispatchEmail({
    to: order.customer?.email,
    subject: w.subject,
    html,
    from: getFromAddress('PAIRO Custom Design'),
    label: `Custom order confirmation (#${order.orderNumber})`,
    critical: true,
  });
}

/**
 * Send Admin Notification for Custom Order Design Request
 */
export async function sendAdminCustomOrderNotification(order) {
  if (!isSmtpConfigured()) {
    console.log(`[Email Simulation] Admin notified of Custom Order ${order.orderNumber}`);
    return;
  }

  const adminEmail = await resolveAdminEmail(`custom order notification #${order.orderNumber}`);
  if (!adminEmail) return;

  const item = order.items?.[0] || {};
  const c = item.customization || {};
  const storeUrl = emailStoreUrl();
  const rows = customizationSpecRows(c, { showNone: true });
  const artworkHtml = customizationArtworkHtml(c, storeUrl, { showNone: true });

  const dashboardUrl = `${process.env.NEXTAUTH_URL || 'https://pairolifestyle.com'}/admin/orders/${order._id}`;
  const html = emailShell({
    eyebrow: 'Admin Notification',
    heading: 'New Custom Order Request',
    bodyHtml: `
      ${emailPanel(fieldTable(
        fieldRow('Request Number', `#${escapeHtml(order.orderNumber)}`) +
        fieldRow('Customer', escapeHtml(order.shippingAddress?.fullName || 'N/A')) +
        fieldRow('Email', escapeHtml(order.customer?.email || 'N/A')) +
        fieldRow('Phone', escapeHtml(order.shippingAddress?.phone || 'N/A')) +
        fieldRow('Address', escapeHtml([order.shippingAddress?.street, order.shippingAddress?.city, order.shippingAddress?.state, order.shippingAddress?.zip, order.shippingAddress?.country].filter(Boolean).join(', ') || 'N/A')) +
        fieldRow('Product', escapeHtml(item.name || 'N/A'))
      ))}
      ${emailPanel(fieldTable(rows), { title: 'Design Specifications' })}
      ${emailPanel(artworkHtml, { title: 'Artwork / Logos' })}
      ${order.customerNote ? emailPanel(`<p style="margin:0;font-size:13px;color:${BRAND.ink};line-height:1.7;white-space:pre-wrap;">${escapeHtml(order.customerNote)}</p>`, { title: 'Customization Details' }) : ''}
      ${buttonBlock(dashboardUrl, 'View Order & Specifications')}
    `,
  });

  await dispatchEmail({
    to: adminEmail,
    subject: `New Custom Order: #${order.orderNumber} by ${order.shippingAddress?.fullName || 'Guest'}`,
    html,
    from: getFromAddress('PAIRO System'),
    label: `Admin custom order notification (#${order.orderNumber})`,
  });
}

// ─── PRODUCT Q&A EMAILS ────────────────────────────────────────────────────────

/**
 * Send Question Submission Confirmation Email to Customer
 */
export async function sendQuestionConfirmationEmail({ customerEmail, customerName, productName }) {
  const w = await wording('questionReceived', { name: String(customerName || '').split(' ')[0] || 'there', product: productName || '' });
  const html = emailShell({
    eyebrow: 'Customer Experience',
    heading: w.heading,
    ...(w.intro ? { subheading: w.intro } : {}),
    bodyHtml: `
      <p style="margin:0 0 16px;color:${BRAND.muted};font-size:14px;">Dear ${escapeHtml(customerName || 'Customer')},</p>
      <p style="margin:0 0 10px;color:${BRAND.ink};font-size:15px;line-height:1.7;">Thank you for your question regarding <strong>${escapeHtml(productName)}</strong>.</p>
      <p style="margin:0;color:${BRAND.muted};font-size:14px;line-height:1.7;">Our team will review it and get back to you shortly.</p>
    `,
  });

  await dispatchEmail({ to: customerEmail, subject: w.subject, html, from: getFromAddress('PAIRO Store'), label: 'Question confirmation' });
}

/**
 * Send Admin Notification for a New Customer Question
 */
export async function sendAdminQuestionNotification({ customerName, customerEmail, productName, questionText }) {
  if (!isSmtpConfigured()) {
    console.log(`[Email Simulation] Admin notified of new question by ${customerName}`);
    return;
  }

  const adminEmail = await resolveAdminEmail('new product question');
  if (!adminEmail) return;

  const dateStr = new Date().toLocaleString();
  const html = emailShell({
    eyebrow: 'Admin Notification',
    heading: 'New Product Question',
    bodyHtml: `
      ${emailPanel(fieldTable(
        fieldRow('Customer Name', escapeHtml(customerName)) +
        fieldRow('Customer Email', escapeHtml(customerEmail)) +
        fieldRow('Product Name', escapeHtml(productName)) +
        fieldRow('Submitted Date', dateStr)
      ))}
      ${emailPanel(`<p style="margin:0;color:${BRAND.ink};font-size:14px;line-height:1.6;font-style:italic;">“${escapeHtml(questionText)}”</p>`, { title: 'Submitted Question' })}
      ${buttonBlock(`${process.env.NEXTAUTH_URL || 'https://pairolifestyle.com'}/admin/products/questions`, 'Moderate Questions & Answers')}
    `,
  });

  await dispatchEmail({
    to: adminEmail,
    subject: `New Q&A Question on ${productName} by ${customerName}`,
    html,
    from: getFromAddress('PAIRO Store System'),
    label: 'Admin question notification',
  });
}

/**
 * Send Question Reply Email to Customer
 */
export async function sendQuestionReplyEmail({ customerEmail, customerName, originalQuestion, replyText, productName, productSlug }) {
  const w = await wording('questionAnswered', { name: String(customerName || '').split(' ')[0] || 'there', product: productName || '' });
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXTAUTH_URL || 'https://pairolifestyle.com';
  const productLink = `${siteUrl}/product/${productSlug}`;
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';

  const html = emailShell({
    eyebrow: 'Customer Experience',
    heading: w.heading,
    ...(w.intro ? { subheading: w.intro } : {}),
    bodyHtml: `
      <p style="margin:0 0 16px;color:${BRAND.muted};font-size:14px;">Dear ${escapeHtml(customerName || 'Customer')},</p>
      <p style="margin:0 0 20px;color:${BRAND.ink};font-size:15px;line-height:1.7;">We've answered your question regarding <strong>${escapeHtml(productName)}</strong>.</p>
      ${emailPanel(`<p style="margin:0;font-size:14px;color:${BRAND.muted};font-style:italic;">“${escapeHtml(originalQuestion)}”</p>`, { title: 'Your Question' })}
      ${emailPanel(`<p style="margin:0;font-size:14px;color:${BRAND.ink};font-weight:600;">${escapeHtml(replyText)}</p>`, { title: `${escapeHtml(storeName)} Store Reply`, accentColor: BRAND.ink })}
      <p style="margin:24px 0 0;font-size:14px;color:${BRAND.ink};">View this Q&amp;A on the product page: <a href="${productLink}" style="color:${BRAND.ink};font-weight:700;text-decoration:underline;">${escapeHtml(productName)}</a></p>
    `,
  });

  await dispatchEmail({ to: customerEmail, subject: w.subject, html, from: getFromAddress('PAIRO Support'), label: 'Question reply' });
}

// ─── CUSTOM JACKET INQUIRY EMAILS ──────────────────────────────────────────────

/**
 * Send a confirmation email to the customer who submitted a Custom Jacket inquiry.
 */
export async function sendCustomJacketConfirmation(toEmail, firstName, inquiry) {
  const w = await wording('customJacketConfirmation', { name: firstName || 'there' });
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const storeUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://pairolifestyle.com';

  const rows = [
    inquiry.jacketType && fieldRow('Jacket Type', escapeHtml(inquiry.jacketType)),
    inquiry.preferredLeather && fieldRow('Leather', escapeHtml(inquiry.preferredLeather)),
    inquiry.preferredColor && fieldRow('Color', escapeHtml(inquiry.preferredColor)),
    inquiry.size && fieldRow('Size', escapeHtml(inquiry.size)),
    inquiry.budget && fieldRow('Budget', escapeHtml(inquiry.budget)),
  ].filter(Boolean).join('');

  const html = emailShell({
    eyebrow: 'Bespoke Jacket Service',
    heading: w.heading,
    subheading: w.intro,
    bodyHtml: `
      ${emailPanel(fieldTable(rows), { title: 'Your Inquiry Summary' })}
      <p style="margin:0 0 24px;color:${BRAND.muted};font-size:14px;line-height:1.7;">While you wait, feel free to explore our existing collection for inspiration.</p>
      ${buttonBlock(`${storeUrl}/shop`, 'Explore Collection')}
    `,
    preheader: 'We’ve received your custom jacket inquiry.',
  });

  await dispatchEmail({
    to: toEmail,
    subject: w.subject,
    html,
    from: getFromAddress(storeName),
    label: 'Custom jacket confirmation',
    critical: true,
  });
}

/**
 * Notify admin of a new Custom Jacket inquiry.
 */
export async function sendCustomJacketAdminNotification(inquiry) {
  const adminEmail = process.env.ADMIN_EMAIL || process.env.STORE_EMAIL || 'support@pairolifestyle.com';
  const storeUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://pairolifestyle.com';

  const customerRows = [
    fieldRow('Name', `${escapeHtml(inquiry.firstName)} ${escapeHtml(inquiry.lastName)}`),
    fieldRow('Email', escapeHtml(inquiry.email)),
    inquiry.phone && fieldRow('Phone', escapeHtml(inquiry.phone)),
    inquiry.address && fieldRow('Address', escapeHtml(inquiry.address)),
    inquiry.country && fieldRow('Location', `${inquiry.city ? escapeHtml(inquiry.city) + ', ' : ''}${escapeHtml(inquiry.country)}`),
  ].filter(Boolean).join('');

  const specRows = [
    inquiry.jacketType && fieldRow('Type', escapeHtml(inquiry.jacketType)),
    inquiry.gender && fieldRow('Gender', escapeHtml(inquiry.gender)),
    inquiry.preferredLeather && fieldRow('Leather', escapeHtml(inquiry.preferredLeather)),
    inquiry.preferredColor && fieldRow('Color', escapeHtml(inquiry.preferredColor)),
    inquiry.size && fieldRow('Size', escapeHtml(inquiry.size)),
    inquiry.budget && fieldRow('Budget', escapeHtml(inquiry.budget)),
    inquiry.deadline && fieldRow('Deadline', escapeHtml(inquiry.deadline)),
  ].filter(Boolean).join('');

  const html = emailShell({
    eyebrow: 'Admin Notification',
    heading: 'New Custom Jacket Inquiry',
    bodyHtml: `
      ${emailPanel(fieldTable(customerRows), { title: 'Customer' })}
      ${emailPanel(fieldTable(specRows), { title: 'Specifications' })}
      ${inquiry.additionalNotes ? emailPanel(`<p style="margin:0;font-size:13px;color:${BRAND.ink};line-height:1.7;">${escapeHtml(inquiry.additionalNotes)}</p>`, { title: 'Customization Details' }) : ''}
      ${inquiry.referenceImages?.length > 0 ? `<p style="margin:0 0 16px;font-size:13px;color:${BRAND.muted};"><strong>Reference Images:</strong> ${inquiry.referenceImages.length} uploaded</p>` : ''}
      ${buttonBlock(`${storeUrl}/admin/custom-jacket-inquiries`, 'View In Dashboard')}
    `,
    preheader: `New inquiry from ${inquiry.firstName} ${inquiry.lastName}.`,
  });

  await dispatchEmail({
    to: adminEmail,
    subject: `New Custom Jacket Inquiry — ${inquiry.firstName} ${inquiry.lastName}`,
    html,
    from: getFromAddress('PAIRO System'),
    label: 'Custom jacket admin notification',
    critical: true,
  });
}

// ─── CUSTOM ORDER: PAYMENT LINK & INVOICE EMAILS ──────────────────────────────

/**
 * Email a Stripe Payment Link to the customer for an admin-finalized Custom Order.
 */
export async function sendPaymentLinkEmail(order, paymentLinkUrl) {
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const firstName = escapeHtml((order.shippingAddress?.fullName || '').split(' ')[0] || 'there');
  const item = order.items?.[0] || {};
  const w = await wording('paymentLink', { name: (order.shippingAddress?.fullName || '').split(' ')[0] || 'there', orderNumber: order.orderNumber, product: item.name || 'Custom Jacket' });
  const total = order.financials?.total || 0;
  const currency = order.financials?.currency || 'USD';

  const html = emailShell({
    eyebrow: 'Bespoke Jacket Service',
    heading: w.heading,
    subheading: w.intro,
    bodyHtml: `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.surface};border:1px solid ${BRAND.border};border-radius:10px;margin:0 0 28px;">
        <tr><td style="padding:24px;text-align:center;">
          <p style="margin:0 0 6px;color:${BRAND.muted};font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;">Amount Due</p>
          <p style="margin:0;color:${BRAND.ink};font-size:34px;font-weight:800;">${mailMoney(total, currency, `${currency} ${total.toLocaleString()}`)}</p>
        </td></tr>
      </table>
      ${buttonBlock(paymentLinkUrl, 'Pay Now')}
      <p style="margin:0;color:${BRAND.faint};font-size:12px;line-height:1.6;">If the button above doesn't work, copy and paste this link into your browser:<br/><a href="${paymentLinkUrl}" style="color:${BRAND.ink};word-break:break-all;">${paymentLinkUrl}</a></p>
    `,
    preheader: `Complete your payment for order #${order.orderNumber}.`,
  });

  await dispatchEmail({
    to: order.customer?.email,
    subject: w.subject,
    html,
    from: getFromAddress(storeName),
    label: `Payment link (#${order.orderNumber})`,
    critical: true,
  });
}

/**
 * Email an HTML invoice to the customer for an order (used for admin-triggered "Send Invoice").
 */
export async function sendOrderInvoiceEmail(order) {
  const w = await wording('invoice', { name: order.shippingAddress?.fullName?.split(' ')[0] || 'there', orderNumber: order.orderNumber });
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const currency = order.financials?.currency || 'USD';
  const fullName = escapeHtml(order.shippingAddress?.fullName || 'Customer');

  const itemsRows = (order.items || []).map((item) => `
    <tr>
      <td style="padding:12px 0;border-bottom:1px solid ${BRAND.border};font-size:13px;color:${BRAND.ink};">${escapeHtml(item.name || '')}</td>
      <td style="padding:12px 0;border-bottom:1px solid ${BRAND.border};font-size:13px;color:${BRAND.muted};text-align:center;">${item.quantity || 1}</td>
      <td style="padding:12px 0;border-bottom:1px solid ${BRAND.border};font-size:13px;color:${BRAND.ink};text-align:right;font-weight:700;">${mailMoney(((item.priceAtPurchase || 0) * (item.quantity || 1)), currency, `${currency} ${((item.priceAtPurchase || 0) * (item.quantity || 1)).toLocaleString()}`)}</td>
    </tr>`).join('');

  const totalsRows = `
    <tr><td style="padding:4px 0;font-size:13px;color:${BRAND.muted};">Subtotal</td><td style="padding:4px 0;font-size:13px;color:${BRAND.ink};text-align:right;">${mailMoney((order.financials?.subtotal || 0), currency, `${currency} ${(order.financials?.subtotal || 0).toLocaleString()}`)}</td></tr>
    ${order.financials?.shippingCost ? `<tr><td style="padding:4px 0;font-size:13px;color:${BRAND.muted};">Shipping</td><td style="padding:4px 0;font-size:13px;color:${BRAND.ink};text-align:right;">${mailMoney(order.financials.shippingCost, currency, `${currency} ${order.financials.shippingCost.toLocaleString()}`)}</td></tr>` : ''}
    ${order.financials?.tax ? `<tr><td style="padding:4px 0;font-size:13px;color:${BRAND.muted};">Tax</td><td style="padding:4px 0;font-size:13px;color:${BRAND.ink};text-align:right;">${mailMoney(order.financials.tax, currency, `${currency} ${order.financials.tax.toLocaleString()}`)}</td></tr>` : ''}
    <tr><td style="padding:14px 0 0;font-size:15px;font-weight:800;color:${BRAND.ink};border-top:2px solid ${BRAND.ink};">Total</td><td style="padding:14px 0 0;font-size:15px;font-weight:800;color:${BRAND.ink};text-align:right;border-top:2px solid ${BRAND.ink};">${mailMoney((order.financials?.total || 0), currency, `${currency} ${(order.financials?.total || 0).toLocaleString()}`)}</td></tr>
  `;

  const paymentCta = order.payment?.status !== 'Paid' && order.paymentLink?.url
    ? `<div style="margin:28px 0 0;padding-top:24px;border-top:1px solid ${BRAND.border};">
        ${buttonBlock(order.paymentLink.url, 'Pay Now')}
        <p style="margin:0;color:${BRAND.faint};font-size:11px;line-height:1.6;text-align:center;">Or copy this link into your browser:<br/><a href="${order.paymentLink.url}" style="color:${BRAND.ink};word-break:break-all;">${order.paymentLink.url}</a></p>
      </div>`
    : '';

  const html = emailShell({
    eyebrow: `Invoice #${order.orderNumber}`,
    heading: w.heading,
    ...(w.intro ? { subheading: w.intro } : {}),
    bodyHtml: `
      <div style="margin-bottom:24px;">
        <p style="margin:0 0 4px;color:${BRAND.muted};font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">Billed To</p>
        <p style="margin:0;color:${BRAND.ink};font-size:14px;font-weight:700;">${fullName}</p>
        <p style="margin:2px 0 0;color:${BRAND.muted};font-size:13px;">${escapeHtml(order.customer?.email || '')}</p>
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:16px;border-collapse:collapse;">
        <thead><tr>
          <th style="text-align:left;padding-bottom:8px;border-bottom:2px solid ${BRAND.ink};font-size:10px;text-transform:uppercase;letter-spacing:1px;color:${BRAND.muted};">Item</th>
          <th style="text-align:center;padding-bottom:8px;border-bottom:2px solid ${BRAND.ink};font-size:10px;text-transform:uppercase;letter-spacing:1px;color:${BRAND.muted};">Qty</th>
          <th style="text-align:right;padding-bottom:8px;border-bottom:2px solid ${BRAND.ink};font-size:10px;text-transform:uppercase;letter-spacing:1px;color:${BRAND.muted};">Total</th>
        </tr></thead>
        <tbody>${itemsRows}</tbody>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${totalsRows}</table>
      <p style="margin:24px 0 0;color:${BRAND.muted};font-size:12px;">Payment status: <strong style="color:${BRAND.ink};">${escapeHtml(order.payment?.status || 'Pending')}</strong></p>
      ${paymentCta}
    `,
    preheader: `Invoice for order #${order.orderNumber}.`,
  });

  await dispatchEmail({
    to: order.customer?.email,
    subject: w.subject,
    html,
    from: getFromAddress(storeName),
    label: `Invoice (#${order.orderNumber})`,
    critical: true,
  });
}

// ─── REFUND RECEIPT ────────────────────────────────────────────────────────────

/**
 * Email the customer proof of a completed refund, with the PDF receipt attached
 * (src/lib/refunds/receiptPdf.js). Throws on a send failure so the admin sees it.
 */
export async function sendRefundReceiptEmail(order, refund, pdfBuffer) {
  const w = await wording('refundReceipt', { name: order.shippingAddress?.fullName?.split(' ')[0] || 'there', orderNumber: order.orderNumber });
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const currency = order.financials?.currency || 'USD';
  const usdMoney = (n) => {
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: 2 }).format(Number(n) || 0);
    } catch {
      return `${currency} ${(Number(n) || 0).toFixed(2)}`;
    }
  };
  const money = (n) => mailMoneyFixed(n, currency, usdMoney(n));
  const fullName = escapeHtml(order.shippingAddress?.fullName || 'there');
  const card = refund.cardLast4
    ? `${escapeHtml(refund.cardBrand ? refund.cardBrand.charAt(0).toUpperCase() + refund.cardBrand.slice(1) : 'Card')} ending in ${escapeHtml(refund.cardLast4)}`
    : 'your original payment method';

  const rows = (refund.items || []).map((line) => `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid ${BRAND.border};font-size:13px;color:${BRAND.ink};">${escapeHtml(line.name || '')}${line.variantTitle ? `<br/><span style="color:${BRAND.muted};font-size:12px;">${escapeHtml(line.variantTitle)}</span>` : ''}</td>
      <td style="padding:10px 0;border-bottom:1px solid ${BRAND.border};font-size:13px;color:${BRAND.muted};text-align:center;">${line.quantity}</td>
      <td style="padding:10px 0;border-bottom:1px solid ${BRAND.border};font-size:13px;color:${BRAND.ink};text-align:right;">${money(line.amount)}</td>
    </tr>`).join('');

  const html = emailShell({
    eyebrow: `Order #${escapeHtml(order.orderNumber)}`,
    heading: w.heading,
    ...(w.intro ? { subheading: w.intro } : {}),
    bodyHtml: `
      <p style="margin:0 0 16px;color:${BRAND.ink};font-size:14px;line-height:1.6;">Hi ${fullName},</p>
      <p style="margin:0 0 20px;color:${BRAND.ink};font-size:14px;line-height:1.6;">We've refunded <strong>${money(refund.amounts?.total)}</strong> to ${card}. Depending on your bank, it usually shows on your statement within 5–10 business days.</p>
      ${rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:16px;border-collapse:collapse;">
        <thead><tr>
          <th style="text-align:left;padding-bottom:8px;border-bottom:2px solid ${BRAND.ink};font-size:10px;text-transform:uppercase;letter-spacing:1px;color:${BRAND.muted};">Refunded item</th>
          <th style="text-align:center;padding-bottom:8px;border-bottom:2px solid ${BRAND.ink};font-size:10px;text-transform:uppercase;letter-spacing:1px;color:${BRAND.muted};">Qty</th>
          <th style="text-align:right;padding-bottom:8px;border-bottom:2px solid ${BRAND.ink};font-size:10px;text-transform:uppercase;letter-spacing:1px;color:${BRAND.muted};">Amount</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>` : ''}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
        <tr><td style="padding:12px 0 0;font-size:15px;font-weight:800;color:${BRAND.ink};border-top:2px solid ${BRAND.ink};">Total refunded</td><td style="padding:12px 0 0;font-size:15px;font-weight:800;color:${BRAND.ink};text-align:right;border-top:2px solid ${BRAND.ink};">${money(refund.amounts?.total)}</td></tr>
      </table>
      <p style="margin:24px 0 0;color:${BRAND.muted};font-size:12px;line-height:1.6;">Receipt ${escapeHtml(refund.receiptNumber || '')}${refund.stripeRefundId ? ` · Payment reference ${escapeHtml(refund.stripeRefundId)}` : ''}. Your refund receipt is attached as a PDF.</p>
    `,
    preheader: `${money(refund.amounts?.total)} refunded for order #${order.orderNumber}.`,
  });

  return dispatchEmail({
    to: order.customer?.email,
    subject: w.subject,
    html,
    from: getFromAddress(storeName),
    label: `Refund receipt (${refund.receiptNumber})`,
    critical: true,
    mailOptions: pdfBuffer
      ? { attachments: [{ filename: `refund-receipt-${refund.receiptNumber || order.orderNumber}.pdf`, content: pdfBuffer, contentType: 'application/pdf' }] }
      : {},
  });
}

// ─── SIZE CONFIRMATION ─────────────────────────────────────────────────────────

/** Address customers' replies should land in (the mailbox we poll over IMAP). */
export function getSizeReplyToAddress() {
  const imapUser = process.env.IMAP_USER || '';
  if (process.env.SIZE_REPLY_TO) return process.env.SIZE_REPLY_TO.trim();
  if (imapUser.includes('@')) return imapUser.trim();
  return getFromAddress();
}

/** Subject line used for the size confirmation email (kept in sync with the reply matcher). */
export function buildSizeConfirmationSubject(orderNumber) {
  return `Action Required: Please confirm your jacket size for Order #${orderNumber} – Pairo Lifestyle`;
}

/**
 * Sends the "Size Confirmation for Jacket Order" template to the customer.
 * Returns { messageId, subject } so the caller can store them for reply matching.
 * Throws if the email could not actually be sent.
 */
function renderSizeChartsHtml(charts = []) {
  const th = `padding:8px 10px;border:1px solid ${BRAND.border};background:${BRAND.surface};color:${BRAND.ink};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;text-align:left;white-space:nowrap;`;
  const td = `padding:8px 10px;border:1px solid ${BRAND.border};color:${BRAND.ink};font-size:13px;`;
  return charts.map((c) => {
    const showName = (c.productNames || []).filter(Boolean).join(', ');
    const table = c.columns?.length
      ? `<div style="overflow-x:auto;"><table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;">
          <thead><tr>${c.columns.map((col) => `<th style="${th}">${escapeHtml(col)}</th>`).join('')}</tr></thead>
          <tbody>${(c.rows || []).map((row) => `<tr>${c.columns.map((_, i) => `<td style="${td}${i === 0 ? 'font-weight:700;' : ''}">${escapeHtml(String(row[i] ?? '-'))}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>`
      : '';
    const image = c.imageUrl
      ? `<div style="margin:14px 0 0;text-align:center;"><img src="${escapeHtml(c.imageUrl)}" alt="Size chart" style="max-width:100%;height:auto;border:1px solid ${BRAND.border};border-radius:10px;" /></div>`
      : '';
    return `<div style="margin:0 0 24px;">
      <p style="margin:0 0 4px;color:${BRAND.ink};font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">${escapeHtml(c.heading || 'Size Chart')}</p>
      ${showName ? `<p style="margin:0 0 10px;color:${BRAND.muted};font-size:12px;">For: ${escapeHtml(showName)}</p>` : ''}
      ${c.description ? `<p style="margin:0 0 10px;color:${BRAND.muted};font-size:12px;line-height:1.6;">${escapeHtml(c.description)}</p>` : ''}
      ${table}${image}
    </div>`;
  }).join('');
}

function renderSizeChartsText(charts = []) {
  return charts.map((c) => {
    const lines = [`${c.heading || 'Size Chart'}${c.productNames?.length ? ` (for: ${c.productNames.join(', ')})` : ''}`];
    if (c.columns?.length) {
      lines.push(c.columns.join(' | '));
      (c.rows || []).forEach((row) => lines.push(c.columns.map((_, i) => row[i] ?? '-').join(' | ')));
    }
    if (c.imageUrl) lines.push(`Size chart image: ${c.imageUrl}`);
    return lines.join('\n');
  }).join('\n\n');
}

export async function sendSizeConfirmationEmail(order, { sizeChartImageUrl, charts = [], messageId } = {}) {
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const clientName = order.shippingAddress?.fullName || order.customer?.name || 'there';
  const orderNumber = order.orderNumber;
  const subject = buildSizeConfirmationSubject(orderNumber);
  const replyTo = getSizeReplyToAddress();
  const supportEmail = (replyTo.match(/<([^>]+)>/)?.[1] || replyTo).trim();
  const phone = (process.env.STORE_PHONE || '').trim();
  const contactLine = [phone, supportEmail].filter(Boolean).join(' | ');

  const para = (t) => `<p style="margin:0 0 18px;color:${BRAND.ink};font-size:14px;line-height:1.7;">${t}</p>`;
  const extraImage = sizeChartImageUrl
    ? `<div style="margin:0 0 24px;text-align:center;"><img src="${escapeHtml(sizeChartImageUrl)}" alt="Size chart" style="max-width:100%;height:auto;border:1px solid ${BRAND.border};border-radius:10px;" /></div>`
    : '';
  const chartBlock = `${renderSizeChartsHtml(charts)}${extraImage}`;

  const html = emailShell({
    eyebrow: `Order #${orderNumber}`,
    heading: 'Please Confirm Your Size',
    bodyHtml: `
      ${para(`Hi ${escapeHtml(clientName)},`)}
      ${para(`Thank you so much for shopping with ${escapeHtml(storeName)}! We have successfully received your payment for your jacket order (Order #${escapeHtml(String(orderNumber))}).`)}
      ${para('Because jacket fits and cuts can sometimes differ from standard clothing sizes, we want to make sure you receive the absolute best fit possible and avoid any sizing issues or hassle with returns later on.')}
      ${para('Could you please take a quick look at the size chart attached below and confirm your correct size?')}
      ${chartBlock}
      ${emailPanel(`<p style="margin:0;color:${BRAND.ink};font-size:14px;line-height:1.7;">Please <strong>reply to this message</strong> with your confirmed size (e.g., Small, Medium, Large, etc.) or your measurements so we can move forward with processing and shipping your order right away.</p>`, { accentColor: BRAND.ink })}
      ${para('If you need any help figuring out your size, feel free to share your height and weight with us, and our team will gladly recommend the best fit for you!')}
      <p style="margin:24px 0 0;color:${BRAND.ink};font-size:14px;line-height:1.7;">Warm regards,<br/><strong>Team ${escapeHtml(storeName)}</strong>${contactLine ? `<br/><span style="color:${BRAND.muted};">${escapeHtml(contactLine)}</span>` : ''}</p>
    `,
    preheader: `Please reply with your size for Order #${orderNumber}.`,
  });

  const text = [
    `Hi ${clientName},`,
    '',
    `Thank you so much for shopping with ${storeName}! We have successfully received your payment for your jacket order (Order #${orderNumber}).`,
    '',
    'Because jacket fits and cuts can sometimes differ from standard clothing sizes, we want to make sure you receive the absolute best fit possible and avoid any sizing issues or hassle with returns later on.',
    '',
    'Could you please take a quick look at the size chart attached below and confirm your correct size?',
    charts.length ? `\n${renderSizeChartsText(charts)}\n` : '',
    sizeChartImageUrl ? `\nSize chart: ${sizeChartImageUrl}\n` : '',
    'Please reply to this message with your confirmed size (e.g., Small, Medium, Large, etc.) or your measurements so we can move forward with processing and shipping your order right away.',
    '',
    'If you need any help figuring out your size, feel free to share your height and weight with us, and our team will gladly recommend the best fit for you!',
    '',
    'Warm regards,',
    '',
    `Team ${storeName}${contactLine ? ` ${contactLine}` : ''}`,
  ].join('\n');

  const info = await dispatchEmail({
    to: order.customer?.email,
    subject,
    html,
    from: getFromAddress(storeName),
    label: `Size confirmation (#${orderNumber})`,
    critical: true,
    mailOptions: { text, replyTo, messageId },
  });

  if (!info) {
    throw new Error('Email was not sent — SMTP is not configured (set EMAIL_SERVER / EMAIL_USER / EMAIL_PASS).');
  }
  return { messageId: info.messageId || messageId, subject };
}

// ─── ABANDONED CART EMAILS ──────────────────────────────────────────────────────

function abandonedCartStoreUrl() {
  return (process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || 'https://pairolifestyle.com').replace(/\/$/, '');
}

// With a recovery token the button restores the cart on whatever device the email is opened on; without one (old
// callers / tests) it is the plain checkout page.
function abandonedCartCheckoutUrl(storeUrl, recoveryToken) {
  return recoveryToken ? `${storeUrl}/checkout?recover=${encodeURIComponent(recoveryToken)}` : `${storeUrl}/checkout`;
}

// Absolute, mail-client-safe image URL (relative /uploads paths were the "broken image box" in the old email). Our own
// uploads get ?em=1 so the hotlink guard in src/middleware.js lets webmail clients (some send a webmail Referer) load them.
function emailImageUrl(src, storeUrl) {
  const s = String(src || '').trim();
  if (!s || s.startsWith('data:')) return '';
  let url = s;
  if (s.startsWith('//')) url = `https:${s}`;
  else if (s.startsWith('/')) url = `${storeUrl}${s}`;
  else if (!/^https?:\/\//i.test(s)) return '';
  if (url.startsWith(storeUrl) && url.includes('/uploads/') && !/[?&]em=1/.test(url)) url += `${url.includes('?') ? '&' : '?'}em=1`;
  return url;
}

// "Hi Pairo" happened because the brand name ended up in the name field. Never greet with the store name, an email
// address, or anything that is not plainly a first name; fall back to "Hey".
function emailFirstName(cart) {
  const raw = String(cart?.contact?.firstName || cart?.shippingAddress?.fullName || '').trim().split(/\s+/)[0] || '';
  const storeWord = String(process.env.STORE_NAME || 'PAIRO Lifestyle').split(/\s+/)[0].toLowerCase();
  if (raw.length < 2 || raw.includes('@') || /\d/.test(raw) || raw.toLowerCase() === storeWord || /^pairo/i.test(raw)) return '';
  return raw;
}

// "$199" / "$24.50" (USD, unchanged) or "Rs 39,200": formatPrice gives exactly the old USD text.
function emailMoney(n, currency = 'USD') {
  return formatPrice(Number(n) || 0, currency);
}

// A real countdown only: it is derived from the code's actual end date, never invented.
function emailExpiryText(expiresAt) {
  if (!expiresAt) return '';
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const hours = Math.ceil(ms / 3600000);
  return hours < 48 ? `Expires in ${hours} hour${hours === 1 ? '' : 's'}` : `Expires in ${Math.ceil(hours / 24)} days`;
}

// Attribute-safe URL (keeps slashes readable; plain escapeHtml turned every / into &#x2F;, which some mail apps mishandle).
const attrUrl = (u) => String(u).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const EMAIL_ACCENT = '#B98A4E'; // warm leather tan, used only for small accents next to the brand brown

function renderRecoveryEmail({ kind, cartSnapshot, voucherCode, offerText, oneTime, recoveryToken, extras = {}, expiresAt = null, currency = 'USD' }) {
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const storeUrl = abandonedCartStoreUrl();
  const checkoutUrl = abandonedCartCheckoutUrl(storeUrl, recoveryToken);
  const items = Array.isArray(cartSnapshot?.items) ? cartSnapshot.items : [];
  const firstName = emailFirstName(cartSnapshot);
  const greeting = firstName ? `Hi ${escapeHtml(firstName)},` : 'Hey,';
  const isReminder = kind === 'reminder';
  const headline = isReminder ? 'Still thinking it over?' : 'Your next favorite jacket is <span style="color:' + EMAIL_ACCENT + ';">waiting.</span>';
  const intro = isReminder
    ? 'Your cart is still saved. This is our last nudge.'
    : voucherCode ? `You left it in your cart. We saved it, and added ${escapeHtml(offerText)} to help you decide.` : 'You left it in your cart, so we saved it for you.';

  // The cart as a compact card: a small picture beside the name, quantity and price (up to 3 lines). A full-width photo
  // was far too big; this keeps the picture recognisable without dominating the email.
  const shown = items.slice(0, 3);
  const itemRow = (it) => {
    const img = emailImageUrl(it.image, storeUrl);
    const qty = Number(it.quantity) || 1;
    return `<tr>
      ${img ? `<td width="96" style="padding:12px 0 12px 14px;vertical-align:middle;"><a href="${checkoutUrl}" style="text-decoration:none;"><img src="${attrUrl(img)}" width="96" alt="${escapeHtml(it.name || 'Your jacket')}" style="display:block;width:96px;max-width:96px;height:auto;max-height:120px;border:0;border-radius:10px;background:#ffffff;" /></a></td>` : ''}
      <td style="padding:12px 14px;vertical-align:middle;">
        <p style="margin:0;color:${BRAND.ink};font-size:15px;font-weight:700;line-height:1.35;">${escapeHtml(it.name || 'Item')}</p>
        <p style="margin:4px 0 0;color:${BRAND.muted};font-size:12px;">Qty ${qty}</p>
      </td>
      <td style="padding:12px 16px 12px 0;vertical-align:middle;text-align:right;color:${BRAND.ink};font-size:15px;font-weight:800;white-space:nowrap;">${emailMoney((Number(it.price) || 0) * qty, currency)}</td>
    </tr>`;
  };
  const heroHtml = shown.length ? `
    <tr><td style="padding:0 32px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.surface};border:1px solid ${BRAND.border};border-radius:12px;">
        ${shown.map(itemRow).join('')}
        ${items.length > shown.length ? `<tr><td colspan="3" style="padding:0 14px 12px;color:${BRAND.muted};font-size:12px;">+ ${items.length - shown.length} more item${items.length - shown.length === 1 ? '' : 's'} in your cart</td></tr>` : ''}
      </table>
    </td></tr>` : '';

  // ── The offer: one big block, with a real expiry line ──
  const expiry = voucherCode ? emailExpiryText(expiresAt) : '';
  const bigOffer = escapeHtml(String(offerText || '').toUpperCase());
  const offerHtml = voucherCode ? `
    <tr><td style="padding:24px 32px 0;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.ink};border-radius:14px;">
        <tr><td style="padding:26px 24px 8px;text-align:center;color:${EMAIL_ACCENT};font-size:11px;font-weight:700;letter-spacing:3px;text-transform:uppercase;">${isReminder ? 'Your code is still active' : 'Exclusive for you'}</td></tr>
        <tr><td style="padding:0 24px;text-align:center;color:#ffffff;font-size:48px;font-weight:800;line-height:1.1;letter-spacing:-1px;">${bigOffer}</td></tr>
        <tr><td style="padding:6px 24px 16px;text-align:center;color:rgba(255,255,255,0.8);font-size:14px;">your entire order</td></tr>
        <tr><td style="padding:0 24px 12px;text-align:center;">
          <span style="display:inline-block;background:#ffffff;border:2px dashed ${EMAIL_ACCENT};border-radius:8px;padding:11px 26px;font-family:'Courier New',monospace;font-size:22px;font-weight:800;letter-spacing:3px;color:${BRAND.ink};">${escapeHtml(voucherCode)}</span>
        </td></tr>
        ${expiry ? `<tr><td style="padding:0 24px 10px;text-align:center;color:#FF8A8A;font-size:13px;font-weight:800;letter-spacing:0.5px;">&#9201; ${escapeHtml(expiry)}</td></tr>` : ''}
        <tr><td style="padding:0 24px 24px;text-align:center;color:rgba(255,255,255,0.75);font-size:12px;line-height:1.5;">We apply it for you at checkout. Just use the same email address this message was sent to.</td></tr>
      </table>
    </td></tr>` : '';

  // ── The button: full width, high contrast ──
  const buttonHtml = `
    <tr><td style="padding:22px 32px 6px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="background:${EMAIL_ACCENT};border-radius:12px;">
        <a href="${checkoutUrl}" style="display:block;padding:19px 24px;font-size:15px;font-weight:800;letter-spacing:2px;text-transform:uppercase;color:${BRAND.ink};text-decoration:none;">Complete my order &rarr;</a>
      </td></tr></table>
    </td></tr>`;

  // ── Trust row (only claims the site itself makes) ──
  const trustCell = (title, sub) => `<td width="33%" style="padding:6px 4px;text-align:center;vertical-align:top;"><p style="margin:0;color:${BRAND.ink};font-size:12px;font-weight:800;line-height:1.3;">${title}</p><p style="margin:3px 0 0;color:${BRAND.muted};font-size:11px;line-height:1.35;">${sub}</p></td>`;
  const trustHtml = `
    <tr><td style="padding:18px 28px 6px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${BRAND.border};border-bottom:1px solid ${BRAND.border};"><tr>
        ${trustCell('Secure checkout', 'Encrypted payment')}${trustCell('Made to order', 'Handcrafted for you')}${trustCell('Tracked delivery', 'Worldwide shipping')}
      </tr></table>
    </td></tr>`;

  // ── A real, approved, verified review (omitted when there is none) ──
  const review = extras?.review;
  const reviewHtml = review?.text ? `
    <tr><td style="padding:22px 36px 4px;text-align:center;">
      <p style="margin:0 0 8px;color:${EMAIL_ACCENT};font-size:18px;letter-spacing:3px;">&#9733;&#9733;&#9733;&#9733;&#9733;</p>
      <p style="margin:0;color:${BRAND.ink};font-size:15px;line-height:1.6;font-style:italic;">&ldquo;${escapeHtml(String(review.text).slice(0, 200))}&rdquo;</p>
      <p style="margin:8px 0 0;color:${BRAND.muted};font-size:10px;font-weight:700;letter-spacing:2px;text-transform:uppercase;">Verified ${escapeHtml(storeName.split(/\s+/)[0])} customer</p>
    </td></tr>` : '';

  // ── Customer favorites: three real, in-stock products ──
  const favs = (Array.isArray(extras?.favorites) ? extras.favorites : []).slice(0, 3);
  const favCell = (p) => {
    const img = emailImageUrl(p.image, storeUrl);
    const url = `${storeUrl}/product/${encodeURIComponent(p.slug || p._id)}`;
    return `<td width="33%" style="padding:0 5px;vertical-align:top;text-align:center;">
      <a href="${url}" style="text-decoration:none;color:${BRAND.ink};display:block;">
        ${img ? `<img src="${attrUrl(img)}" width="130" alt="${escapeHtml(p.name || '')}" style="display:block;width:100%;max-width:130px;max-height:150px;height:auto;margin:0 auto;border:0;border-radius:8px;background:${BRAND.surface};" />` : ''}
        <span style="display:block;margin-top:8px;font-size:12px;font-weight:700;line-height:1.3;color:${BRAND.ink};">${escapeHtml(String(p.name || '').slice(0, 48))}</span>
        <span style="display:block;margin-top:2px;font-size:12px;color:${BRAND.muted};">${emailMoney(p.price, currency)}</span>
      </a></td>`;
  };
  const favHtml = favs.length ? `
    <tr><td style="padding:26px 27px 4px;">
      <p style="margin:0 0 12px;text-align:center;color:${BRAND.ink};font-size:11px;font-weight:800;letter-spacing:3px;text-transform:uppercase;">Customer favorites</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${favs.map(favCell).join('')}</tr></table>
      ${voucherCode ? `<p style="margin:14px 0 0;text-align:center;"><a href="${storeUrl}/shop${recoveryToken ? `?recover=${encodeURIComponent(recoveryToken)}` : ''}" style="color:${BRAND.ink};font-size:12px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;text-decoration:underline;">Use ${escapeHtml(voucherCode)} on anything &rarr;</a></p>` : ''}
    </td></tr>` : '';

  const finePrint = `${voucherCode ? (oneTime ? 'This code was created just for you and can be used once. ' : 'This code is valid for a limited time. ') : ''}${isReminder ? 'Availability is not guaranteed while items are in a cart. ' : ''}If you've already completed your order, you can safely ignore this email.`;

  const storeNameHtml = escapeHtml(storeName);
  const preheader = isReminder
    ? (voucherCode ? `Your saved cart and your ${offerText} code are still waiting.` : 'Your saved cart is still waiting.')
    : (voucherCode ? `We saved your cart, and added ${offerText} to come back.` : 'We saved your cart for you.');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${storeNameHtml}</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.pageBg};font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.pageBg};padding:28px 12px;">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:${BRAND.paper};border-radius:16px;overflow:hidden;border:1px solid ${BRAND.border};">
  <tr><td style="background:${BRAND.ink};padding:22px 32px;text-align:center;">
    <p style="margin:0;color:#ffffff;font-size:20px;font-weight:700;letter-spacing:5px;text-transform:uppercase;">${storeNameHtml}</p>
    <p style="margin:6px 0 0;color:${EMAIL_ACCENT};font-size:10px;font-weight:700;letter-spacing:3px;text-transform:uppercase;">${isReminder ? 'Your cart is still saved' : 'We saved your cart'}</p>
  </td></tr>
  <tr><td style="padding:30px 32px 22px;text-align:center;">
    <p style="margin:0 0 8px;color:${BRAND.muted};font-size:14px;">${greeting}</p>
    <h1 style="margin:0 0 10px;color:${BRAND.ink};font-size:28px;font-weight:800;line-height:1.2;letter-spacing:-0.5px;">${headline}</h1>
    <p style="margin:0;color:${BRAND.muted};font-size:15px;line-height:1.5;">${intro}</p>
  </td></tr>
  ${heroHtml}
  ${offerHtml}
  ${buttonHtml}
  ${trustHtml}
  ${reviewHtml}
  ${favHtml}
  <tr><td style="padding:22px 32px 26px;"><p style="margin:0;color:${BRAND.faint};font-size:11px;line-height:1.6;text-align:center;">${escapeHtml(finePrint)}</p></td></tr>
  <tr><td style="background:${BRAND.surface};border-top:1px solid ${BRAND.border};padding:20px 32px;text-align:center;">
    <p style="margin:0;color:${BRAND.ink};font-size:10px;font-weight:700;letter-spacing:3px;text-transform:uppercase;">${storeNameHtml}</p>
    <p style="margin:6px 0 0;color:${BRAND.faint};font-size:11px;">&copy; ${new Date().getFullYear()} ${storeNameHtml} &middot; <a href="${storeUrl}" style="color:${BRAND.faint};text-decoration:underline;">${storeUrl.replace(/^https?:\/\//, '')}</a></p>
  </td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

/**
 * The automatic "come back" email for an abandoned checkout (see src/lib/abandonedCartService.js). `cartSnapshot` is an
 * AbandonedCart doc (items, contact, shippingAddress...). `voucherCode` is the personal code to feature. `extras` is
 * { review, favorites } fetched by the service (real data only); `voucherExpiresAt` is the code's real end date.
 */
export function buildAbandonedCartEmail(cartSnapshot, voucherCode, { discountPercent = 15, discountLabel = null, oneTime = false, recoveryToken = null, extras = {}, voucherExpiresAt = null, currency = 'USD' } = {}) {
  const offerText = discountLabel || `${discountPercent}% off`;
  const html = renderRecoveryEmail({ kind: 'first', cartSnapshot, voucherCode, offerText, oneTime, recoveryToken, extras, expiresAt: voucherExpiresAt, currency });
  return { subject: `You left something behind — here's ${offerText}`, html };
}

/**
 * Sends the abandoned-cart email. THROWS if SMTP is not configured or the send fails, so the caller
 * (abandonedCartService) can report the real reason and retry on the next run instead of falsely
 * marking the cart as emailed.
 */
export async function sendAbandonedCartEmail(email, cartSnapshot, voucherCode, options = {}) {
  if (!isSmtpConfigured()) throw new Error('SMTP is not configured (SMTP_USER / SMTP_PASS missing) - email was not sent');
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const { subject, html } = buildAbandonedCartEmail(cartSnapshot, voucherCode, { ...options, currency: options.currency || await getStoreCurrency() });
  const info = await dispatchEmail({
    to: email,
    subject,
    html,
    from: getFromAddress(storeName),
    label: `Abandoned cart recovery (${email})`,
    critical: true,
  });
  // Hand back the mail server response (messageId, accepted...) plus the subject, for the activity log.
  return { ...(info || {}), subject };
}

/**
 * The one-time follow-up sent ~24h after the first abandoned-cart email when the shopper still has not ordered.
 * It re-mentions the SAME code (no new voucher is created) and carries its own recovery link to the same saved cart.
 */
export function buildAbandonedCartReminderEmail(cartSnapshot, voucherCode, { discountLabel = null, discountPercent = 15, oneTime = false, recoveryToken = null, extras = {}, voucherExpiresAt = null, currency = 'USD' } = {}) {
  const offerText = discountLabel || `${discountPercent}% off`;
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const html = renderRecoveryEmail({ kind: 'reminder', cartSnapshot, voucherCode, offerText, oneTime, recoveryToken, extras, expiresAt: voucherExpiresAt, currency });
  return { subject: `Your cart is still waiting at ${storeName}`, html };
}

/** Sends the one-time reminder. THROWS on failure, exactly like sendAbandonedCartEmail, so the caller can retry/back off. */
export async function sendAbandonedCartReminderEmail(email, cartSnapshot, voucherCode, options = {}) {
  if (!isSmtpConfigured()) throw new Error('SMTP is not configured (SMTP_USER / SMTP_PASS missing) - email was not sent');
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const { subject, html } = buildAbandonedCartReminderEmail(cartSnapshot, voucherCode, { ...options, currency: options.currency || await getStoreCurrency() });
  const info = await dispatchEmail({
    to: email,
    subject,
    html,
    from: getFromAddress(storeName),
    label: `Abandoned cart reminder (${email})`,
    critical: true,
  });
  return { ...(info || {}), subject };
}

// ─── CUSTOMER-SPECIFIC COUPON EMAILS ────────────────────────────────────────────

/**
 * Notifies a customer they've been personally given a discount code, sent
 * automatically when an admin adds their email to a coupon's "specific
 * customers" list and the coupon is active (see src/app/api/admin/discounts/route.js).
 * Never throws — best-effort, mirrors sendAbandonedCartEmail's resilience.
 */
export async function sendCouponAssignedEmail(email, discount) {
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const storeUrl = (process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || 'https://pairolifestyle.com').replace(/\/$/, '');
  const currency = await getStoreCurrency();

  const valueText = discount.type === 'percentage'
    ? `${Number(discount.value)}% off`
    : `${mailMoney(Number(discount.value), currency, `$${Number(discount.value).toLocaleString()}`)} off`;

  const conditions = [
    discount.minPurchase > 0 && `Minimum purchase of ${mailMoney(Number(discount.minPurchase), currency, `$${Number(discount.minPurchase).toLocaleString()}`)}`,
    discount.maxDiscountAmount && `Capped at ${mailMoney(Number(discount.maxDiscountAmount), currency, `$${Number(discount.maxDiscountAmount).toLocaleString()}`)} off`,
    discount.endDate && `Valid until ${new Date(discount.endDate).toLocaleDateString()}`,
  ].filter(Boolean).join(' · ');

  const voucherHtml = emailPanel(`
    <p style="margin:0 0 14px;color:${BRAND.ink};font-size:15px;line-height:1.6;">You've been personally given <strong>${escapeHtml(valueText)}</strong> at ${escapeHtml(storeName)}. Use this code at checkout:</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 16px;"><tr><td style="background:${BRAND.paper};border:2px dashed ${BRAND.ink};border-radius:8px;padding:12px 24px;">
      <span style="font-family:monospace;font-size:20px;font-weight:800;letter-spacing:2px;color:${BRAND.ink};">${escapeHtml(discount.code)}</span>
    </td></tr></table>
    ${conditions ? `<p style="margin:0 0 16px;color:${BRAND.muted};font-size:12px;">${escapeHtml(conditions)}</p>` : ''}
    ${emailButton(`${storeUrl}/shop`, 'Start Shopping', { align: 'left' })}
  `, { title: 'A Gift For You', accentColor: BRAND.ink });

  const w = await wording('couponAssigned', { value: valueText });
  const html = emailShell({
    eyebrow: 'Just For You',
    heading: w.heading,
    subheading: w.intro,
    bodyHtml: voucherHtml,
    preheader: `You've been given ${valueText} at ${storeName}.`,
  });

  return dispatchEmail({
    to: email,
    subject: w.subject,
    html,
    from: getFromAddress(storeName),
    label: `Customer-specific coupon assigned (${email})`,
  });
}

/**
 * Confirmation to the company that submitted a Corporate Gifting quote request.
 */
export async function sendCorporateGiftingConfirmation(toEmail, contactName, inquiry) {
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const storeUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://pairolifestyle.com';

  const rows = [
    inquiry.company && fieldRow('Company', escapeHtml(inquiry.company)),
    inquiry.occasion && fieldRow('Occasion', escapeHtml(inquiry.occasion)),
    inquiry.quantity && fieldRow('Packs', escapeHtml(inquiry.quantity)),
    inquiry.items?.length > 0 && fieldRow('Items', escapeHtml(inquiry.items.join(', '))),
    inquiry.budget && fieldRow('Budget / pack', escapeHtml(inquiry.budget)),
    inquiry.deliveryDate && fieldRow('Needed by', escapeHtml(inquiry.deliveryDate)),
  ].filter(Boolean).join('');

  const html = emailShell({
    eyebrow: 'Corporate Gifting',
    heading: `Thank You, ${escapeHtml(contactName)}!`,
    subheading: `We've received your corporate gifting request. Our team will review it and send you a quote within <strong>24 hours</strong>.`,
    bodyHtml: `
      ${emailPanel(fieldTable(rows), { title: 'Your Request Summary' })}
      <p style="margin:0 0 24px;color:${BRAND.muted};font-size:14px;line-height:1.7;">No payment is required at this stage.</p>
      ${buttonBlock(`${storeUrl}/shop`, 'Explore Collection')}
    `,
    preheader: 'We’ve received your corporate gifting request.',
  });

  await dispatchEmail({
    to: toEmail,
    subject: `Your Corporate Gifting Request — We'll Be In Touch!`,
    html,
    from: getFromAddress(storeName),
    label: 'Corporate gifting confirmation',
    critical: true,
  });
}

/**
 * Notify admin of a new Corporate Gifting quote request.
 */
export async function sendCorporateGiftingAdminNotification(inquiry) {
  const adminEmail = process.env.ADMIN_EMAIL || process.env.STORE_EMAIL || 'support@pairolifestyle.com';
  const storeUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://pairolifestyle.com';

  const contactRows = [
    fieldRow('Company', escapeHtml(inquiry.company)),
    fieldRow('Contact', escapeHtml(inquiry.contactName)),
    fieldRow('Email', escapeHtml(inquiry.email)),
    inquiry.phone && fieldRow('Phone', escapeHtml(inquiry.phone)),
    inquiry.country && fieldRow('Location', `${inquiry.city ? escapeHtml(inquiry.city) + ', ' : ''}${escapeHtml(inquiry.country)}`),
  ].filter(Boolean).join('');

  const packRows = [
    inquiry.occasion && fieldRow('Occasion', escapeHtml(inquiry.occasion)),
    inquiry.quantity && fieldRow('Packs', escapeHtml(inquiry.quantity)),
    inquiry.budget && fieldRow('Budget / pack', escapeHtml(inquiry.budget)),
    inquiry.deliveryDate && fieldRow('Needed by', escapeHtml(inquiry.deliveryDate)),
    inquiry.items?.length > 0 && fieldRow('Items', escapeHtml(inquiry.items.join(', '))),
    inquiry.branding && fieldRow('Branding', escapeHtml(inquiry.branding)),
    inquiry.packaging && fieldRow('Packaging', escapeHtml(inquiry.packaging)),
    inquiry.leather && fieldRow('Leather', escapeHtml(inquiry.leather)),
    inquiry.brandColors && fieldRow('Brand colors', escapeHtml(inquiry.brandColors)),
    inquiry.greetingCard && fieldRow('Greeting card', 'Yes'),
  ].filter(Boolean).join('');

  const html = emailShell({
    eyebrow: 'Admin Notification',
    heading: 'New Corporate Gifting Request',
    bodyHtml: `
      ${emailPanel(fieldTable(contactRows), { title: 'Company' })}
      ${emailPanel(fieldTable(packRows), { title: 'Pack Details' })}
      ${inquiry.notes ? emailPanel(`<p style="margin:0;font-size:13px;color:${BRAND.ink};line-height:1.7;">${escapeHtml(inquiry.notes)}</p>`, { title: 'Notes' }) : ''}
      <p style="margin:0 0 16px;font-size:13px;color:${BRAND.muted};"><strong>Uploads:</strong> ${inquiry.logos?.length || 0} logo file(s), ${inquiry.referenceImages?.length || 0} reference image(s)</p>
      ${buttonBlock(`${storeUrl}/admin/corporate-gifting-inquiries`, 'View In Dashboard')}
    `,
    preheader: `New corporate gifting request from ${inquiry.company}.`,
  });

  await dispatchEmail({
    to: adminEmail,
    subject: `New Corporate Gifting Request — ${inquiry.company}`,
    html,
    from: getFromAddress('PAIRO System'),
    label: 'Corporate gifting admin notification',
    critical: true,
  });
}

// ─── VIDEO REVIEW THANK-YOU ─────────────────────────────────────────────────────

/**
 * Thank-you email sent when a customer's video review was approved: carries their personal one-time code.
 * THROWS on a send failure so the caller can record it (approval must never depend on it).
 */
export async function sendReviewRewardEmail(email, firstName, code, percent = 10) {
  const w = await wording('reviewReward', { name: String(firstName || '').trim() || 'there', percent });
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const storeUrl = (process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || 'https://pairolifestyle.com').replace(/\/$/, '');
  const name = escapeHtml(String(firstName || '').trim() || 'there');

  const codeHtml = emailPanel(`
    <p style="margin:0 0 14px;color:${BRAND.ink};font-size:15px;line-height:1.6;">Here is your personal <strong>${percent}% off</strong> code for your next order:</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 16px;"><tr><td style="background:${BRAND.paper};border:2px dashed ${BRAND.ink};border-radius:8px;padding:12px 24px;">
      <span style="font-family:monospace;font-size:20px;font-weight:800;letter-spacing:2px;color:${BRAND.ink};">${escapeHtml(code)}</span>
    </td></tr></table>
    ${emailButton(`${storeUrl}/shop`, 'Shop Now', { align: 'left' })}
  `, { title: 'Your Thank-You Code', accentColor: BRAND.ink });

  const html = emailShell({
    eyebrow: 'Thank You',
    heading: w.heading,
    subheading: w.intro,
    bodyHtml: `${codeHtml}
      <p style="margin:0;color:${BRAND.faint};font-size:12px;line-height:1.6;border-top:1px solid ${BRAND.border};padding-top:20px;">
        This code was created just for you. It can be used once, and only with the email address this message was sent to.
      </p>`,
    preheader: `Thank you! Here is ${percent}% off your next order.`,
  });

  return dispatchEmail({
    to: email,
    subject: w.subject,
    html,
    from: getFromAddress(storeName),
    label: `Video review thank-you (${email})`,
    critical: true,
  });
}

// ─── REFER A FRIEND (src/lib/referrals/service.js) ─────────────────────────────
// Both emails are built from the owner's plain-text settings (subject / heading / body with {placeholders}); every
// value is HTML-escaped. Both THROW when SMTP is missing or the send fails, so the caller never marks them sent.

function referralCodeBox(code) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 16px;"><tr><td style="background:${BRAND.paper};border:2px dashed ${BRAND.ink};border-radius:8px;padding:12px 24px;">
      <span style="font-family:monospace;font-size:20px;font-weight:800;letter-spacing:2px;color:${BRAND.ink};">${escapeHtml(String(code || ''))}</span>
    </td></tr></table>`;
}

function referralParagraphs(text, vars) {
  return plainTextToParagraphs(fillPlaceholders(text, vars), escapeHtml)
    .map((p) => `<p style="margin:0 0 16px;color:${BRAND.muted};font-size:14px;line-height:1.7;">${p}</p>`)
    .join('');
}

const formatEmailDate = (d) => new Date(d).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

/** Pure: the "Refer a friend" invite. */
export function buildReferralInviteEmail({ firstName, code, friendPercent, rewardPercent, minPurchase = 0, subject, heading, body, currency = 'USD' }) {
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const storeUrl = (process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || 'https://pairolifestyle.com').replace(/\/$/, '');
  const vars = { firstName: String(firstName || '').trim() || 'there', code, percent: friendPercent, rewardPercent, store: storeName };
  const minText = Number(minPurchase) > 0 ? ` on orders of ${mailMoneyFixed(Number(minPurchase), currency, `$${Number(minPurchase).toFixed(2)}`)} or more` : '';

  const codeHtml = emailPanel(`
    <p style="margin:0 0 14px;color:${BRAND.ink};font-size:15px;line-height:1.6;">Your friend gets <strong>${escapeHtml(String(friendPercent))}% off</strong> their first order with this code:</p>
    ${referralCodeBox(code)}
    ${emailButton(`${storeUrl}/shop`, 'Visit the shop', { align: 'left' })}
  `, { title: 'Your Referral Code', accentColor: BRAND.ink });

  const html = emailShell({
    eyebrow: 'Refer a Friend',
    heading: escapeHtml(fillSubject(heading, vars)),
    bodyHtml: `${referralParagraphs(body, vars)}${codeHtml}
      <p style="margin:0;color:${BRAND.faint};font-size:12px;line-height:1.6;border-top:1px solid ${BRAND.border};padding-top:20px;">
        Each friend can use your code once, on their first order${escapeHtml(minText)}. You can't use your own code. One coupon code can be used per order.
      </p>`,
    preheader: `Give a friend ${friendPercent}% off and get ${rewardPercent}% off yourself.`,
  });
  return { subject: fillSubject(subject, vars), html };
}

/** Pure: "your friend ordered, here is your reward". */
export function buildReferralRewardEmail({ firstName, code, percent, expiresAt = null, subject, body }) {
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const storeUrl = (process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || 'https://pairolifestyle.com').replace(/\/$/, '');
  const vars = { firstName: String(firstName || '').trim() || 'there', code, percent, store: storeName };

  const codeHtml = emailPanel(`
    <p style="margin:0 0 14px;color:${BRAND.ink};font-size:15px;line-height:1.6;">Your <strong>${escapeHtml(String(percent))}% off</strong> code for your next order:</p>
    ${referralCodeBox(code)}
    ${emailButton(`${storeUrl}/shop`, 'Shop Now', { align: 'left' })}
  `, { title: 'Your Thank-You Code', accentColor: BRAND.ink });

  const html = emailShell({
    eyebrow: 'Thank You',
    heading: 'Your friend ordered',
    bodyHtml: `${referralParagraphs(body, vars)}${codeHtml}
      <p style="margin:0;color:${BRAND.faint};font-size:12px;line-height:1.6;border-top:1px solid ${BRAND.border};padding-top:20px;">
        This code was created just for you. It can be used once, only with the email address this message was sent to${expiresAt ? `, until ${escapeHtml(formatEmailDate(expiresAt))}` : ''}. One coupon code can be used per order.
      </p>`,
    preheader: `Thank you! Here is ${percent}% off your next order.`,
  });
  return { subject: fillSubject(subject, vars), html };
}

// Sent directly (not through dispatchEmail) so neither the address nor the code ever reaches the server logs.
async function sendReferralMail(to, subject, html, { text, headers, from, replyTo } = {}) {
  if (!to) throw new Error('No recipient address');
  const info = await transporter.sendMail({
    from: from || getFromAddress(process.env.STORE_NAME || 'PAIRO Lifestyle'), to, subject, html,
    ...(text ? { text } : {}), ...(headers ? { headers } : {}), ...(replyTo ? { replyTo } : {}),
  });
  return { messageId: info?.messageId || '', subject };
}

/**
 * A Refer a Friend email already built from a design (src/lib/referrals/design.js). Throws like the two below.
 * `from` / `replyTo`: the Marketing settings' sender, when set (else the store's default sender).
 */
export async function sendReferralMessage(to, { subject, html, text, headers, from, replyTo } = {}) {
  if (!isSmtpConfigured()) throw new Error('SMTP is not configured (SMTP_USER / SMTP_PASS missing) - email was not sent');
  return sendReferralMail(to, subject, html, { text, headers, from, replyTo });
}

// options.design: the saved email design (ReferralSettings.inviteDesign / rewardDesign). A visual builder or HTML
// design is sent by src/lib/referrals/design.js; otherwise (classic) the email is built here from the texts.
export async function sendReferralInviteEmail(to, options) {
  if (!isSmtpConfigured()) throw new Error('SMTP is not configured (SMTP_USER / SMTP_PASS missing) - email was not sent');
  if (isCustomDesign(options?.design)) {
    const { sendDesignedReferralEmail } = await import('./referrals/design');
    return sendDesignedReferralEmail('invite', to, options);
  }
  const { subject, html } = buildReferralInviteEmail({ ...options, currency: options?.currency || await getStoreCurrency() });
  return sendReferralMail(to, subject, html);
}

export async function sendReferralRewardEmail(to, options) {
  if (!isSmtpConfigured()) throw new Error('SMTP is not configured (SMTP_USER / SMTP_PASS missing) - email was not sent');
  if (isCustomDesign(options?.design)) {
    const { sendDesignedReferralEmail } = await import('./referrals/design');
    return sendDesignedReferralEmail('reward', to, options);
  }
  const { subject, html } = buildReferralRewardEmail(options);
  return sendReferralMail(to, subject, html);
}

// ─── POST-DELIVERY FEEDBACK REQUEST ─────────────────────────────────────────────

const TRUSTPILOT_URL = 'https://www.trustpilot.com/review/pairolifestyle.com';

/** Pure: builds the "how was your order?" email (Trustpilot link + video-review invitation). */
export function buildFeedbackEmail(order) {
  const storeName = process.env.STORE_NAME || 'PAIRO Lifestyle';
  const storeUrl = (process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || 'https://pairolifestyle.com').replace(/\/$/, '');
  const firstName = String(order?.shippingAddress?.fullName || '').trim().split(' ')[0] || 'there';
  const items = (Array.isArray(order?.items) ? order.items : []).filter((i) => i && i.productId).slice(0, 3);

  const productButtons = items.map((item) => `<div style="margin:0 0 10px;">${emailButton(`${storeUrl}/product/${encodeURIComponent(String(item.productId))}`, `Review: ${String(item.name || 'your item').slice(0, 40)}`, { align: 'left', secondary: true })}</div>`).join('');

  const html = emailShell({
    eyebrow: 'Your Order Was Delivered',
    heading: 'How Did We Do?',
    subheading: `Hi ${escapeHtml(firstName)}, your order #${escapeHtml(order?.orderNumber || '')} has been delivered. We hope you love it! Your feedback helps other customers and means the world to us.`,
    bodyHtml: `
      ${emailPanel(`<p style="margin:0 0 16px;color:${BRAND.ink};font-size:14px;line-height:1.7;">It takes a minute: tell the world what you think of PAIRO on Trustpilot.</p>${emailButton(TRUSTPILOT_URL, 'Review us on Trustpilot', { align: 'left' })}`, { title: 'Leave a Review', accentColor: BRAND.ink })}
      ${emailPanel(`<p style="margin:0 0 14px;color:${BRAND.ink};font-size:14px;line-height:1.7;">Record a short video of your PAIRO piece and post it as a review on our website. Once our team approves it, we will email you a personal <strong>10% off</strong> code for your next order.</p>${productButtons}`, { title: 'Share a video review and get 10% off your next order', accentColor: BRAND.ink })}
      <p style="margin:0;color:${BRAND.faint};font-size:12px;line-height:1.6;">Thank you for choosing ${escapeHtml(storeName)}. If anything is not right with your order, just reply to this email and we will make it right.</p>
    `,
    preheader: 'Tell us how we did, and get 10% off your next order with a video review.',
  });
  return { subject: `How was your PAIRO order? Share a video review & get 10% off`, html };
}

/** Sends the feedback request. THROWS when SMTP is missing or the send fails; returns the mail server info. */
export async function sendFeedbackRequestEmail(order, { to } = {}) {
  if (!isSmtpConfigured()) throw new Error('SMTP is not configured (SMTP_USER / SMTP_PASS missing) - email was not sent');
  const { subject, html } = buildFeedbackEmail(order);
  const info = await dispatchEmail({
    to: to || order?.customer?.email,
    subject,
    html,
    from: getFromAddress(process.env.STORE_NAME || 'PAIRO Lifestyle'),
    label: `Feedback request (${to || order?.customer?.email})`,
    critical: true,
  });
  return { ...(info || {}), subject };
}

/**
 * "Your order is on its way": the carrier, tracking number (linked to the carrier's page when there
 * is one), shipped and estimated delivery dates, and a button to the order's tracking page. Sent
 * from the "Shipment tracking" box on Edit order. Throws when the email could not be sent, so the
 * caller can say so.
 */
export async function sendShipmentEmail(order) {
  if (!isSmtpConfigured()) throw new Error('SMTP is not configured (SMTP_USER / SMTP_PASS missing) - email was not sent');
  const t = order.tracking || {};
  const carrier = String(t.carrier || '').trim();
  const number = String(t.number || '');
  const trackingUrl = t.url || '';
  const firstName = order.shippingAddress?.fullName?.split(' ')[0] || 'there';
  const w = await wording('shipment', { name: firstName, orderNumber: order.orderNumber, carrier, withCarrier: carrier ? ` with ${carrier}` : '' });
  // Date-only values are stored at noon UTC, so they read the same day everywhere.
  const day = (d) => (d ? new Date(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');
  const numberHtml = `<span style="font-family:Menlo,Consolas,monospace;">${escapeHtml(formatTrackingNumber(number))}</span>`;
  const storeUrl = (process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || 'https://pairolifestyle.com').replace(/\/$/, '');
  const trackPageUrl = `${storeUrl}${orderTrackingPath(order._id)}`;

  const rows = [
    fieldRow('Order', `#${escapeHtml(order.orderNumber)}`),
    carrier ? fieldRow('Carrier', escapeHtml(carrier)) : '',
    fieldRow('Tracking number', trackingUrl ? `<a href="${escapeHtml(trackingUrl)}" target="_blank" style="color:${BRAND.ink};text-decoration:underline;">${numberHtml}</a>` : numberHtml),
    t.shippedAt ? fieldRow('Shipped on', escapeHtml(day(t.shippedAt))) : '',
    t.estimatedDelivery ? fieldRow('Estimated delivery', escapeHtml(day(t.estimatedDelivery))) : '',
  ].join('');

  const carrierButton = trackingUrl
    ? `<div style="text-align:center;margin:6px 0 12px;">${emailButton(escapeHtml(trackingUrl), carrier ? `Track on ${carrier}` : 'Track your package', { secondary: true })}</div>`
    : '';
  const html = emailShell({
    eyebrow: 'Order Shipped',
    heading: w.heading,
    subheading: w.intro,
    bodyHtml: `${emailPanel(fieldTable(rows), { title: 'Tracking details', accentColor: BRAND.ink })}${carrierButton}${buttonBlock(trackPageUrl, 'View order status')}`,
    preheader: `Order #${order.orderNumber} has shipped${carrier ? ` with ${carrier}` : ''}.`,
  });

  return dispatchEmail({
    to: order.customer?.email,
    subject: w.subject,
    html,
    from: getFromAddress(process.env.STORE_NAME || 'PAIRO Lifestyle'),
    label: `Shipment tracking (#${order.orderNumber})`,
    critical: true,
  });
}
