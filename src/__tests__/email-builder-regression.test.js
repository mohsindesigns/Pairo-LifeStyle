// Regression guard for the email builder: the drag-and-drop builder's code is shared with the
// sign-up form builder, and email campaigns must keep saving the same JSON and sending the same
// HTML. The snapshot (__snapshots__/email-builder-regression.test.js.snap) was generated from
// origin/main before the builder was factored out; any change in it is a change in real emails.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { buildEmail } from "@/components/admin/marketing/builder/email-html";
import { normalizeBlocks, normalizeDesign, validateBlocks, BLOCK_LIBRARY, BLOCK_LABELS, defaultProps } from "@/components/admin/marketing/builder/blocks";
import { STARTER_TEMPLATES } from "@/components/admin/marketing/builder/starters";
import { STARTERS as CART_STARTERS } from "@/lib/cartReminders/content";

const SETTINGS = {
  fromName: "PAIRO Lifestyle",
  physicalAddress: "1 Leather Lane\nLahore, Pakistan",
  footerText: "",
  brand: { accent: "#4a2e1d", background: "#f3efe7" },
  logoUrl: "https://pairolifestyle.com/logo.png",
};
const DATA = {
  social: [{ network: "instagram", url: "https://instagram.com/pairo" }],
  blogCategories: ["Style"],
};

const all = [
  ...STARTER_TEMPLATES.map((s) => ({ key: `email:${s.key}`, ...s })),
  ...CART_STARTERS.map((s) => ({ key: `cart:${s.key}`, ...s, design: {} })),
];

beforeAll(() => {
  vi.useFakeTimers({ now: new Date("2026-06-01T12:00:00Z"), toFake: ["Date"] });
});
afterAll(() => {
  vi.useRealTimers();
});

describe("email builder output is unchanged", () => {
  it("block catalogue", () => {
    expect({ library: BLOCK_LIBRARY, labels: BLOCK_LABELS, defaults: Object.fromEntries(BLOCK_LIBRARY.map((b) => [b.type, b.type === "columns" ? "(ids)" : defaultProps(b.type)])) }).toMatchSnapshot();
  });

  for (const s of all) {
    it(`${s.key}: saved JSON, issues and HTML`, () => {
      const blocks = normalizeBlocks(s.blocks);
      expect(blocks).toMatchSnapshot("normalised blocks");
      expect(normalizeDesign(s.design, SETTINGS.brand)).toMatchSnapshot("design");
      expect(validateBlocks(blocks)).toMatchSnapshot("issues");
      const sent = buildEmail({ blocks: s.blocks, design: s.design, subject: s.subject, preheader: s.preheader, settings: SETTINGS, data: DATA, baseUrl: "https://pairolifestyle.com" });
      expect(sent.html).toMatchSnapshot("sent html");
      expect(sent.text).toMatchSnapshot("sent text");
      const preview = buildEmail({ blocks: s.blocks, design: s.design, subject: s.subject, preheader: s.preheader, settings: SETTINGS, data: DATA, baseUrl: "https://pairolifestyle.com", preview: true });
      expect(preview.html).toMatchSnapshot("preview html");
    });
  }
});
