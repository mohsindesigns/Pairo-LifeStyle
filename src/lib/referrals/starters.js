// Starter designs for the two Refer a Friend emails (Marketing › Refer a Friend › Edit email design › Start from a
// template). Each starter has a visual builder version (blocks) and an HTML version, in Pairo's look: warm cream page,
// white card, leather-brown ink and buttons, tan accents (the same palette as the abandoned-cart reminders).
// Client-safe: no database, no Node APIs.
//
// Copy rules: no invented urgency or numbers; every amount comes from a merge tag (the live settings).

import { defaultProps } from "@/components/admin/marketing/builder/blocks";

const INK = "#4A2E1D";
const ACCENT = "#B98A4E";
const PAGE = "#F3EFE7";
const SURFACE = "#F6F2EA";
const LINE = "#E3DACB";
const MUTED = "#6F655B";
const BODY = "#5B4F45";
const FONT = "'Plus Jakarta Sans',Arial,Helvetica,sans-serif";

// ── visual builder helpers ─────────────────────────────────────────────────────────────────────

function visualBlocks(key, list) {
  return [...list, ["footer", {}]].map(([type, props = {}], i) => ({ id: `${key}-${i + 1}`, type, props: { ...defaultProps(type), ...props } }));
}
const child = (key, n, type, props) => ({ id: `${key}-c${n}`, type, props: { ...defaultProps(type), ...props } });

const logo = ["logo", { layout: "mark_name", align: "center", size: 40 }];
const heading = (text, { eyebrow = "", level = 1, align = "center" } = {}) => ["heading", { text, level, align, eyebrow }];
const text = (html, extra = {}) => ["text", { html, align: "left", size: "md", panel: false, ...extra }];
const shopButton = (label, extra = {}) => ["button", { label, url: "{{shop_link}}", align: "center", color: "", variant: "solid", fullWidth: false, ...extra }];
const terms = text("<p>{{terms}}</p>", { size: "sm", align: "center" });
const divider = ["divider", { style: "line" }];
const spacer = (height = 8) => ["spacer", { height }];

// ── HTML helpers ───────────────────────────────────────────────────────────────────────────────

function codeBox({ label, code = "{{code}}", note = "", dark = false }) {
  const bg = dark ? INK : SURFACE;
  const sub = dark ? "rgba(255,255,255,0.8)" : MUTED;
  return `
          <tr><td style="padding:22px 0 0;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${bg};border:1px solid ${dark ? INK : LINE};border-radius:14px;">
              <tr><td align="center" style="padding:22px 20px 8px;color:${dark ? ACCENT : MUTED};font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:3px;text-transform:uppercase;">${label}</td></tr>
              <tr><td align="center" style="padding:6px 20px 8px;">
                <span style="display:inline-block;background:#ffffff;border:2px dashed ${ACCENT};border-radius:8px;padding:12px 26px;font-family:'Courier New',Courier,monospace;font-size:24px;font-weight:800;letter-spacing:4px;color:${INK};">${code}</span>
              </td></tr>
              <tr><td align="center" style="padding:6px 20px 22px;color:${sub};font-family:${FONT};font-size:13px;line-height:1.5;">${note}</td></tr>
            </table>
          </td></tr>`;
}

function button(label) {
  return `
          <tr><td align="center" style="padding:26px 0 0;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="background:${INK};border-radius:12px;">
              <a href="{{shop_link}}" style="display:inline-block;padding:16px 34px;font-family:${FONT};font-size:14px;font-weight:800;letter-spacing:2px;text-transform:uppercase;color:#ffffff;text-decoration:none;">${label}</a>
            </td></tr></table>
          </td></tr>`;
}

function twoSteps(left, right) {
  // Each step is its own small table inside a padded cell, so the gap between them survives every mail app.
  const cell = ([title, body], pad) =>
    `<td width="50%" valign="top" style="${pad}">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${SURFACE};border:1px solid ${LINE};border-radius:12px;">
                  <tr><td style="padding:16px 14px;font-family:${FONT};">
                    <div style="font-size:15px;font-weight:800;color:${INK};line-height:1.35;">${title}</div>
                    <div style="padding-top:6px;font-size:14px;line-height:1.55;color:${BODY};">${body}</div>
                  </td></tr>
                </table>
              </td>`;
  return `
          <tr><td style="padding:22px 0 0;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
              ${cell(left, "padding-right:6px;")}
              ${cell(right, "padding-left:6px;")}
            </tr></table>
          </td></tr>`;
}

function htmlShell({ eyebrow = "", heading: h, intro, rows, smallPrint = "{{terms}}" }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{{store_name}}</title>
</head>
<body style="margin:0;padding:0;background:${PAGE};font-family:${FONT};color:${INK};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${PAGE};">
  <tr><td align="center" style="padding:24px 12px;">
    <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;background:#ffffff;border-radius:16px;">
      <tr><td align="center" style="padding:28px 28px 4px;font-family:${FONT};font-size:18px;font-weight:800;letter-spacing:5px;text-transform:uppercase;color:${INK};">{{store_name}}</td></tr>
      <tr><td style="padding:18px 28px 30px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${
          eyebrow ? `\n          <tr><td align="center" style="padding:0 0 10px;font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:3px;text-transform:uppercase;color:${ACCENT};">${eyebrow}</td></tr>` : ""
        }
          <tr><td align="center" style="padding:0 0 14px;"><h1 style="margin:0;font-family:${FONT};font-size:28px;line-height:1.2;color:${INK};">${h}</h1></td></tr>
          <tr><td align="center" style="font-family:${FONT};font-size:16px;line-height:1.6;color:${BODY};">${intro}</td></tr>${rows}
          <tr><td align="center" style="padding:24px 0 0;font-family:${FONT};font-size:12px;line-height:1.6;color:${MUTED};">${smallPrint}</td></tr>
        </table>
      </td></tr>
      <tr><td align="center" style="border-top:1px solid ${LINE};padding:18px 28px 22px;font-family:${FONT};font-size:12px;line-height:1.6;color:${MUTED};">
        {{store_name}}<br>
        {{physical_address}}<br>
        <a href="{{unsubscribe_url}}" style="color:${MUTED};text-decoration:underline;">Unsubscribe</a>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>
`;
}

// ── the starters ───────────────────────────────────────────────────────────────────────────────

const INVITE_STARTERS = [
  {
    key: "gift",
    name: "Share the gift",
    description: "Headline offer, the code, what each of you gets, and four of your featured products.",
    preheader: "Give a friend {{friend_percent}}% off, and get {{reward_percent}}% off yourself.",
    blocks: visualBlocks("inv-gift", [
      logo,
      heading("Give {{friend_percent}}% off. Get {{reward_percent}}% off.", { eyebrow: "Refer a friend" }),
      text("<p>Hi {{first_name|there}}, thank you for shopping with us. We hope you love your order! Know someone who would love it too? Share your personal code with them.</p>", { align: "center" }),
      ["coupon", { code: "{{code}}", text: "Your personal code", note: "Your friend enters it at checkout", tone: "cream" }],
      ["columns", {
        panel: true,
        left: [
          child("inv-gift", 1, "heading", { text: "They get {{friend_percent}}% off", level: 3, align: "left", eyebrow: "" }),
          child("inv-gift", 2, "text", { html: "<p>Your friend, on their first order with your code.</p>", align: "left", size: "sm", panel: false }),
        ],
        right: [
          child("inv-gift", 3, "heading", { text: "You get {{reward_percent}}% off", level: 3, align: "left", eyebrow: "" }),
          child("inv-gift", 4, "text", { html: "<p>We email you a thank-you code once their order is complete.</p>", align: "left", size: "sm", panel: false }),
        ],
      }],
      shopButton("Shop the collection"),
      spacer(12),
      ["divider", { style: "accent" }],
      heading("Pieces they’ll love", { level: 2, eyebrow: "Our favourites" }),
      ["products", { source: "featured", productIds: [], count: 4, columns: 2, showPrice: true, buttonLabel: "View" }],
      divider,
      terms,
    ]),
    html: htmlShell({
      eyebrow: "Refer a friend",
      heading: "Give {{friend_percent}}% off. Get {{reward_percent}}% off.",
      intro: "Hi {{first_name|there}}, thank you for shopping with us. We hope you love your order! Know someone who would love it too? Share your personal code with them.",
      rows:
        codeBox({ label: "Your code to share", note: "Your friend enters it at checkout" }) +
        twoSteps(["Your friend gets {{friend_percent}}% off", "On their first order, with your code."], ["You get {{reward_percent}}% off", "We email you a thank-you code once their order is complete."]) +
        button("Visit the shop"),
    }),
  },
  {
    key: "note",
    name: "Personal note",
    description: "A short letter with the code. Calm and simple.",
    preheader: "A little thank-you, and something to share with a friend.",
    blocks: visualBlocks("inv-note", [
      logo,
      heading("A little something to share", { eyebrow: "" }),
      text("<p>Hi {{first_name|there}},</p><p>Thank you for choosing us. We hope your order feels made for you.</p><p>If a friend has been looking for something special, pass on your personal code below. They get <strong>{{friend_percent}}% off</strong> their first order, and when it is complete we will send you <strong>{{reward_percent}}% off</strong> your next one.</p>"),
      ["coupon", { code: "{{code}}", text: "", note: "" }],
      text("<p>With thanks,<br>The {{store_name}} team</p>"),
      shopButton("Browse the collection", { variant: "outline" }),
      terms,
    ]),
    html: htmlShell({
      heading: "A little something to share",
      intro: `<div style="text-align:left;">Hi {{first_name|there}},<br><br>Thank you for choosing us. We hope your order feels made for you.<br><br>If a friend has been looking for something special, pass on your personal code below. They get <strong>{{friend_percent}}% off</strong> their first order, and when it is complete we will send you <strong>{{reward_percent}}% off</strong> your next one.</div>`,
      rows:
        codeBox({ label: "Your personal code", note: "" }) +
        `
          <tr><td style="padding:22px 0 0;font-family:${FONT};font-size:16px;line-height:1.6;color:${BODY};">With thanks,<br>The {{store_name}} team</td></tr>` +
        button("Browse the collection"),
    }),
  },
  {
    key: "bold",
    name: "Bold offer",
    description: "Big percent, dark code panel, three simple steps.",
    preheader: "Your friends get {{friend_percent}}% off with your code.",
    blocks: visualBlocks("inv-bold", [
      logo,
      heading("{{friend_percent}}% off for your friends", { eyebrow: "Just for you, {{first_name|there}}" }),
      text("<p>Share your code. Your friend saves on their first order, and you get {{reward_percent}}% off as a thank-you.</p>", { align: "center" }),
      ["coupon", { code: "{{code}}", text: "Share this code", note: "{{friend_percent}}% off a friend’s first order" }],
      text("<ol><li><strong>Share</strong> your code with a friend.</li><li><strong>They order</strong> and save {{friend_percent}}%.</li><li><strong>You get</strong> {{reward_percent}}% off your next order by email.</li></ol>", { panel: true, size: "sm" }),
      shopButton("Start shopping", { fullWidth: true }),
      terms,
    ]),
    html: htmlShell({
      eyebrow: "Just for you, {{first_name|there}}",
      heading: `<span style="font-size:40px;line-height:1.1;">{{friend_percent}}% off</span><br>for your friends`,
      intro: "Share your code. Your friend saves on their first order, and you get {{reward_percent}}% off as a thank-you.",
      rows:
        codeBox({ label: "Share this code", note: "{{friend_percent}}% off a friend’s first order", dark: true }) +
        `
          <tr><td style="padding:22px 0 0;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${SURFACE};border:1px solid ${LINE};border-radius:12px;">
              <tr><td style="padding:16px 18px;font-family:${FONT};font-size:14px;line-height:1.8;color:${BODY};">
                <strong style="color:${INK};">1. Share</strong> your code with a friend.<br>
                <strong style="color:${INK};">2. They order</strong> and save {{friend_percent}}%.<br>
                <strong style="color:${INK};">3. You get</strong> {{reward_percent}}% off your next order by email.
              </td></tr>
            </table>
          </td></tr>` +
        button("Start shopping"),
    }),
  },
];

const REWARD_STARTERS = [
  {
    key: "thanks",
    name: "Thank-you gift",
    description: "Your friend ordered: the reward code, front and centre.",
    preheader: "Thank you! Here is {{reward_percent}}% off your next order.",
    blocks: visualBlocks("rwd-thanks", [
      logo,
      heading("Your friend ordered. Thank you!", { eyebrow: "A thank-you from us" }),
      text("<p>Hi {{first_name|there}}, a friend just ordered with your referral code. Thank you for spreading the word! Here is your reward.</p>", { align: "center" }),
      ["coupon", { code: "{{code}}", text: "{{reward_percent}}% off your next order", note: "{{expiry_note}}" }],
      shopButton("Shop now"),
      divider,
      terms,
    ]),
    html: htmlShell({
      eyebrow: "A thank-you from us",
      heading: "Your friend ordered. Thank you!",
      intro: "Hi {{first_name|there}}, a friend just ordered with your referral code. Thank you for spreading the word! Here is your reward.",
      rows: codeBox({ label: "{{reward_percent}}% off your next order", note: "{{expiry_note}}" }) + button("Shop now"),
    }),
  },
  {
    key: "note",
    name: "Personal note",
    description: "A short letter with the code.",
    preheader: "Your friend used your code. This one is for you.",
    blocks: visualBlocks("rwd-note", [
      logo,
      heading("This one is for you", { eyebrow: "" }),
      text("<p>Hi {{first_name|there}},</p><p>Your friend just placed an order with your code. We are so glad you shared us with them.</p><p>As promised, here is <strong>{{reward_percent}}% off</strong> your next order.</p>"),
      ["coupon", { code: "{{code}}", text: "", note: "{{expiry_note}}" }],
      text("<p>With thanks,<br>The {{store_name}} team</p>"),
      shopButton("Find your next piece", { variant: "outline" }),
      terms,
    ]),
    html: htmlShell({
      heading: "This one is for you",
      intro: `<div style="text-align:left;">Hi {{first_name|there}},<br><br>Your friend just placed an order with your code. We are so glad you shared us with them.<br><br>As promised, here is <strong>{{reward_percent}}% off</strong> your next order.</div>`,
      rows:
        codeBox({ label: "Your reward code", note: "{{expiry_note}}" }) +
        `
          <tr><td style="padding:22px 0 0;font-family:${FONT};font-size:16px;line-height:1.6;color:${BODY};">With thanks,<br>The {{store_name}} team</td></tr>` +
        button("Find your next piece"),
    }),
  },
  {
    key: "bold",
    name: "Bold reward",
    description: "Big percent and a dark code panel.",
    preheader: "{{reward_percent}}% off your next order, from us.",
    blocks: visualBlocks("rwd-bold", [
      logo,
      heading("{{reward_percent}}% off, on us", { eyebrow: "You earned it, {{first_name|there}}" }),
      text("<p>A friend ordered with your code. Here is your thank-you, ready to use on your next order.</p>", { align: "center" }),
      ["coupon", { code: "{{code}}", text: "Your reward code", note: "{{expiry_note}}" }],
      shopButton("Use my reward", { fullWidth: true }),
      terms,
    ]),
    html: htmlShell({
      eyebrow: "You earned it, {{first_name|there}}",
      heading: `<span style="font-size:40px;line-height:1.1;">{{reward_percent}}% off</span><br>on us`,
      intro: "A friend ordered with your code. Here is your thank-you, ready to use on your next order.",
      rows: codeBox({ label: "Your reward code", note: "{{expiry_note}}", dark: true }) + button("Use my reward"),
    }),
  },
];

export const REFERRAL_STARTERS = { invite: INVITE_STARTERS, reward: REWARD_STARTERS };

export function startersFor(kind) {
  return kind === "reward" ? REWARD_STARTERS : INVITE_STARTERS;
}

export function referralStarter(kind, key) {
  return startersFor(kind).find((s) => s.key === key) || null;
}
