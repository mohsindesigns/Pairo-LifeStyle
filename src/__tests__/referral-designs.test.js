import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

// Own database (dropped at the end): the designed emails read the marketing settings and record an EmailMessage.
{
  const u = new URL(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/pairo");
  if (!["127.0.0.1", "localhost"].includes(u.hostname)) throw new Error("referral-designs.test.js only runs against a local MongoDB");
  u.pathname = "/pairo_referral_designs_test";
  process.env.MONGODB_URI = u.toString();
}

// Only the SMTP hand-off is replaced; rendering and recording are real.
const sent = vi.hoisted(() => {
  // Fake SMTP credentials so the real sendReferral*Email functions get past their SMTP check; nothing reaches a
  // server because sendReferralMessage (the hand-off) is mocked.
  if (!process.env.SMTP_USER && !process.env.EMAIL_USER) {
    process.env.EMAIL_USER = "test-user@example.com";
    process.env.EMAIL_PASS = "test-pass";
    process.env.EMAIL_SERVER = "127.0.0.1";
  }
  return [];
});
vi.mock("@/lib/email", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    isSmtpConfigured: () => true,
    sendReferralMessage: vi.fn(async (to, mail) => {
      sent.push({ to, ...mail });
      return { messageId: `<test-${sent.length}@pairo>`, subject: mail.subject };
    }),
  };
});

import dbConnect from "@/lib/db";
import EmailMessage from "@/models/EmailMessage";
import { cleanReferralDesign, isCustomDesign, referralTags, DEFAULT_DESIGN } from "@/lib/referrals/designs";
import { REFERRAL_STARTERS } from "@/lib/referrals/starters";
import { applyReferralTags, renderReferralDesign, sendDesignedReferralEmail, previewReferralEmail, senderOf } from "@/lib/referrals/design";
import { cleanReferralSettings, saveReferralSettings, getReferralSettings } from "@/lib/referrals/service";
import { validateBlocks } from "@/components/admin/marketing/builder/blocks";

const INVITE_VARS = { firstName: "Dana <b>", code: "REF-7KQ2MX", friendPercent: 25, rewardPercent: 20, minPurchase: 50 };
const REWARD_VARS = { firstName: "Dana", code: "RWD-4HT9PA", percent: 20, expiresAt: new Date("2027-03-01T12:00:00Z") };
const REFERRAL_TAG = /\{\{\s*(code|first_name|friend_percent|reward_percent|terms|expiry_note|shop_link|store_name)\b/i;

beforeAll(async () => {
  await dbConnect();
});

afterAll(async () => {
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
});

describe("cleanReferralDesign", () => {
  it("keeps only the known fields and adds the footer block", () => {
    const { value, error } = cleanReferralDesign({ mode: "visual", preheader: "Hi\nthere", blocks: [{ id: "a", type: "heading", props: { text: "Hello" } }], design: { accent: "#000000" }, evil: 1 });
    expect(error).toBeUndefined();
    expect(Object.keys(value).sort()).toEqual(["blocks", "design", "html", "mode", "preheader"]);
    expect(value.preheader).toBe("Hi there");
    expect(value.blocks.at(-1).type).toBe("footer");
  });

  it("refuses an unknown mode, empty HTML, huge HTML and non-list blocks", () => {
    expect(cleanReferralDesign({ mode: "fancy" }).error).toMatch(/Classic, Visual builder or HTML/);
    expect(cleanReferralDesign({ mode: "html", html: "  " }).error).toMatch(/empty/);
    expect(cleanReferralDesign({ mode: "html", html: "x".repeat(300 * 1024) }).error).toMatch(/290 KB/);
    expect(cleanReferralDesign({ mode: "visual", blocks: "nope" }).error).toMatch(/list/);
    expect(cleanReferralDesign(null).error).toBeTruthy();
  });

  it("classic is not a custom design", () => {
    expect(isCustomDesign(DEFAULT_DESIGN)).toBe(false);
    expect(isCustomDesign({ mode: "visual" })).toBe(true);
    expect(isCustomDesign({ mode: "html" })).toBe(true);
    expect(isCustomDesign(undefined)).toBe(false);
  });

  it("the service accepts designs through the allowed-fields list", () => {
    const { value, errors } = cleanReferralSettings({ inviteDesign: { mode: "html", html: "<p>{{code}}</p>" }, rewardDesign: { mode: "bad" } });
    expect(value.inviteDesign.mode).toBe("html");
    expect(errors.join(" ")).toMatch(/Reward email design/);
  });
});

describe("merge tags", () => {
  it("fills the invite and reward values, with the minimum order and end date in the small print", () => {
    const inv = referralTags("invite", INVITE_VARS, { money: (n) => `$${n.toFixed(2)}`, shopUrl: "https://x.test/shop" });
    expect(inv).toMatchObject({ code: "REF-7KQ2MX", friend_percent: "25", reward_percent: "20", shop_link: "https://x.test/shop" });
    expect(inv.terms).toMatch(/first order of \$50\.00 or more/);
    const rw = referralTags("reward", REWARD_VARS);
    expect(rw.expiry_note).toBe("Valid until March 1, 2027");
    expect(referralTags("reward", { ...REWARD_VARS, expiresAt: null }).expiry_note).toBe("Valid on any future order");
  });

  it("escapes values, uses fallbacks, is case-insensitive and leaves unknown tags for later", () => {
    const out = applyReferralTags("<p>{{first_name|there}} {{CODE}} {{unknown}} {{unsubscribe_link}}</p>", { first_name: "<b>x</b>", code: "REF-1" });
    expect(out).toBe("<p>&lt;b&gt;x&lt;/b&gt; REF-1 {{unknown}} {{unsubscribe_url}}</p>");
    expect(applyReferralTags("Hi {{first_name|there}}", { first_name: "" })).toBe("Hi there");
  });
});

describe("starter templates", () => {
  for (const kind of ["invite", "reward"]) {
    for (const s of REFERRAL_STARTERS[kind]) {
      it(`${kind} / ${s.name}: the code is in both versions and the builder finds no errors`, () => {
        expect(s.html).toMatch(/\{\{code\}\}/);
        expect(JSON.stringify(s.blocks)).toMatch(/\{\{code\}\}/);
        expect(validateBlocks(s.blocks).filter((p) => p.level === "error")).toEqual([]);
      });

      for (const mode of ["visual", "html"]) {
        it(`${kind} / ${s.name} (${mode}) renders with every tag filled in`, async () => {
          const vars = kind === "invite" ? INVITE_VARS : REWARD_VARS;
          const { subject, html, text } = await renderReferralDesign(kind, {
            design: { mode, preheader: s.preheader, blocks: s.blocks, design: {}, html: s.html },
            subjectTemplate: kind === "invite" ? "{percent}% off for {firstName}" : "Here is {percent}% off",
            vars,
            to: "dana@example.com",
            token: "A".repeat(32),
          });
          expect(html).toContain(vars.code);
          expect(html).not.toMatch(REFERRAL_TAG);
          expect(html).not.toMatch(/\{\{\s*unsubscribe_url/);
          expect(html).toContain("/api/marketing/unsubscribe?t=" + "A".repeat(32));
          expect(html).not.toContain("<b>"); // the customer's name is escaped
          expect(text).toContain(vars.code);
          expect(subject).toBe(kind === "invite" ? "25% off for Dana <b>" : "Here is 20% off");
        });
      }
    }
  }
});

describe("sender", () => {
  it("uses the Marketing settings' From email and Reply-to only when they are real addresses", () => {
    expect(senderOf({ fromName: "PAIRO Lifestyle", fromEmail: "Hello@Pairolifestyle.com", replyTo: "support@pairolifestyle.com" }))
      .toEqual({ from: '"PAIRO Lifestyle" <hello@pairolifestyle.com>', replyTo: "support@pairolifestyle.com" });
    expect(senderOf({ fromName: "PAIRO", fromEmail: "", replyTo: "" })).toEqual({});
    expect(senderOf({ fromName: 'Bad"\r\nBcc: x', fromEmail: "not-an-email" })).toEqual({});
    expect(senderOf({ fromName: 'A"<b>', fromEmail: "a@b.co" }).from).toBe('"Ab" <a@b.co>');
  });
});

describe("sending and preview", () => {
  it("sends a designed email with an unsubscribe header and records it (no HTML kept)", async () => {
    const s = REFERRAL_STARTERS.invite[0];
    const r = await sendDesignedReferralEmail("invite", "dana@example.com", {
      ...INVITE_VARS, subject: "Give {percent}%", design: { mode: "visual", preheader: s.preheader, blocks: s.blocks, design: {}, html: "" },
    });
    expect(r.subject).toBe("Give 25%");
    const mail = sent.at(-1);
    expect(mail.to).toBe("dana@example.com");
    expect(mail.html).toContain("REF-7KQ2MX");
    const token = mail.headers["List-Unsubscribe"].match(/t=([A-Za-z0-9_-]{32})/)[1];
    const msg = await EmailMessage.findOne({ token }).lean();
    expect(msg).toMatchObject({ kind: "transactional", status: "sent", to: "dana@example.com" });
    expect(msg.html).toBeUndefined();
  });

  it("the email module sends a custom design through the design path, and classic the old way", async () => {
    // The real sendReferralRewardEmail (only its SMTP hand-off, sendReferralMessage, is mocked).
    const email = await import("@/lib/email");
    const before = sent.length;
    await email.sendReferralRewardEmail("dana@example.com", {
      ...REWARD_VARS, subject: "Reward", body: "x", design: { mode: "html", html: "<p>{{code}} {{expiry_note}}</p>" },
    });
    expect(sent.length).toBe(before + 1);
    expect(sent.at(-1).html).toContain("RWD-4HT9PA Valid until March 1, 2027");
  });

  it("previews every mode, including classic", async () => {
    const classic = await previewReferralEmail("invite", { design: DEFAULT_DESIGN, subject: "{percent}% off", heading: "Hello", body: "Share {code}", settings: { friendPercent: 30, referrerPercent: 30 } });
    expect(classic.html).toContain("REF-SAMPLE");
    expect(classic.subject).toBe("30% off");
    const visual = await previewReferralEmail("reward", { design: { mode: "visual", blocks: REFERRAL_STARTERS.reward[0].blocks }, subject: "Yay", settings: { referrerPercent: 15, rewardValidDays: 0 }, baseUrl: "http://localhost:3000" });
    expect(visual.html).toContain("RWD-SAMPLE");
    expect(visual.html).toContain("Valid on any future order");
  });

  it("saves and loads a design with the settings", async () => {
    const s = REFERRAL_STARTERS.reward[1];
    await saveReferralSettings({ rewardDesign: { mode: "visual", preheader: s.preheader, blocks: s.blocks, design: {}, html: s.html } });
    const got = await getReferralSettings();
    expect(got.rewardDesign.mode).toBe("visual");
    expect(got.rewardDesign.blocks.length).toBe(s.blocks.length);
    expect(got.inviteDesign.mode).toBe("classic");
  });
});
