import { describe, it, expect } from "vitest";
import { normalizeCountdownInput, publicSaleCountdown } from "@/lib/saleCountdown";
import { countdownAppliesTo } from "@/components/layout/SaleCountdownBar";

// Countdown banner settings on a coupon (Discount.countdown): what the admin API accepts, what the storefront is
// given, and which pages show it. No database needed.

describe("normalizeCountdownInput", () => {
  it("fills defaults", () => {
    const { value } = normalizeCountdownInput({ enabled: true });
    expect(value).toMatchObject({
      enabled: true, template: "split", placement: "all", showWithinHours: 0, sticky: true, dismissible: true,
      headline: "", ctaText: "", ctaLink: "", barColor: "", accentColor: "",
    });
  });

  it("falls back on unknown template and placement", () => {
    const { value } = normalizeCountdownInput({ template: "flashy", placement: "everywhere" });
    expect(value.template).toBe("split");
    expect(value.placement).toBe("all");
  });

  it("keeps valid choices and trims text", () => {
    const { value } = normalizeCountdownInput({
      enabled: true, template: "ticker", placement: "no-checkout", showWithinHours: "48", sticky: false,
      dismissible: false, headline: "  New   Year Sale ", ctaText: "Shop", ctaLink: "/shop", barColor: "#2B1A12",
      accentColor: "#e9cfa3",
    });
    expect(value).toMatchObject({
      template: "ticker", placement: "no-checkout", showWithinHours: 48, sticky: false, dismissible: false,
      headline: "New Year Sale", ctaText: "Shop", ctaLink: "/shop", barColor: "#2B1A12", accentColor: "#e9cfa3",
    });
  });

  it("caps long text", () => {
    const { value } = normalizeCountdownInput({ headline: "x".repeat(200), ctaText: "y".repeat(100) });
    expect(value.headline).toHaveLength(80);
    expect(value.ctaText).toHaveLength(30);
  });

  it("accepts on-site paths and http(s) links only", () => {
    expect(normalizeCountdownInput({ ctaLink: "https://pairo.com/sale" }).value.ctaLink).toBe("https://pairo.com/sale");
    expect(normalizeCountdownInput({ ctaLink: "javascript:alert(1)" }).error).toBeTruthy();
    expect(normalizeCountdownInput({ ctaLink: "//evil.example" }).error).toBeTruthy();
    expect(normalizeCountdownInput({ ctaLink: "data:text/html,hi" }).error).toBeTruthy();
  });

  it("rejects colours that are not hex", () => {
    expect(normalizeCountdownInput({ barColor: "red; background:url(x)" }).error).toBeTruthy();
    expect(normalizeCountdownInput({ accentColor: "#fff" }).error).toBeTruthy();
  });

  it("treats a bad hour window as the whole sale", () => {
    expect(normalizeCountdownInput({ showWithinHours: -5 }).value.showWithinHours).toBe(0);
    expect(normalizeCountdownInput({ showWithinHours: "soon" }).value.showWithinHours).toBe(0);
  });
});

describe("publicSaleCountdown", () => {
  const base = {
    _id: "64b000000000000000000001", code: "NEWYEAR30", type: "percentage", value: 30,
    endDate: new Date("2027-01-01T23:59:59Z"), startDate: new Date("2026-12-05T00:00:00Z"),
    updatedAt: new Date("2026-12-07T10:00:00Z"), usageCount: 400, usageLimit: 1000,
    countdown: { enabled: true, template: "split" },
  };

  it("an automatic sale shows its name and no code", () => {
    const p = publicSaleCountdown({ ...base, autoApply: true, autoApplyLabel: "New Year Sale" });
    expect(p).toMatchObject({ off: "30%", saleName: "New Year Sale", code: null, template: "split" });
  });

  it("a code coupon tells shoppers the code", () => {
    expect(publicSaleCountdown({ ...base, autoApply: false }).code).toBe("NEWYEAR30");
  });

  it("formats a fixed amount", () => {
    expect(publicSaleCountdown({ ...base, type: "fixed", value: 20 }).off).toBe("$20");
  });

  it("never sends usage numbers", () => {
    const p = publicSaleCountdown({ ...base, autoApply: true });
    expect(p).not.toHaveProperty("usageCount");
    expect(p).not.toHaveProperty("usageLimit");
  });

  it("changes version when the coupon is saved again (so a closed bar comes back after edits)", () => {
    const a = publicSaleCountdown(base);
    const b = publicSaleCountdown({ ...base, updatedAt: new Date("2026-12-08T10:00:00Z") });
    expect(a.version).not.toBe(b.version);
  });
});

describe("countdownAppliesTo", () => {
  const cd = (placement) => ({ placement });
  it("shows nowhere without a sale", () => expect(countdownAppliesTo(null, "/")).toBe(false));
  it("every page", () => {
    expect(countdownAppliesTo(cd("all"), "/checkout")).toBe(true);
  });
  it("homepage only", () => {
    expect(countdownAppliesTo(cd("home"), "/")).toBe(true);
    expect(countdownAppliesTo(cd("home"), "/shop")).toBe(false);
  });
  it("every page except cart and checkout", () => {
    expect(countdownAppliesTo(cd("no-checkout"), "/shop")).toBe(true);
    expect(countdownAppliesTo(cd("no-checkout"), "/cart")).toBe(false);
    expect(countdownAppliesTo(cd("no-checkout"), "/checkout/success")).toBe(false);
    expect(countdownAppliesTo(cd("no-checkout"), "/cartography")).toBe(true);
  });
});
