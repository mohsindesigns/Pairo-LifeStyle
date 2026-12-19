import { describe, it, expect } from "vitest";
import { SOCIAL_PLATFORMS, socialHref, socialRows, visibleSocials } from "@/lib/socialLinks";
import { PAYMENT_MARKS, visiblePaymentMarks } from "@/lib/paymentMarks";

describe("social links", () => {
  it("builds links that open", () => {
    expect(socialHref("pinterest", " https://www.pinterest.com/pairo ")).toBe("https://www.pinterest.com/pairo");
    expect(socialHref("pinterest", "pinterest.com/pairo")).toBe("https://pinterest.com/pairo");
    expect(socialHref("whatsapp", "+1 307 449 2070")).toBe("https://wa.me/13074492070");
    for (const bad of ["", "#", "@pairo", "javascript:alert(1)", "12", null]) expect(socialHref("whatsapp", bad), String(bad)).toBe("");
  });

  it("shows only ticked profiles with a link, in the saved order", () => {
    const list = [
      { platform: "tiktok", url: "https://tiktok.com/@a", enabled: true },
      { platform: "facebook", url: "https://facebook.com/a", enabled: false },
      { platform: "twitter", url: "", enabled: true },
      { platform: "pinterest", url: "https://pinterest.com/a", enabled: true },
    ];
    expect(visibleSocials(list).map((s) => s.platform)).toEqual(["tiktok", "pinterest"]);
    expect(visibleSocials(undefined)).toEqual([]);
    expect(visibleSocials([], "https://wa.me/1555").map((s) => s.label)).toEqual(["WhatsApp"]);
    expect(visibleSocials([{ platform: "whatsapp", url: "https://wa.me/1", enabled: false }], "https://wa.me/2")).toEqual([]);
  });

  it("lists every platform in the settings, saved ones first", () => {
    const rows = socialRows([{ platform: "youtube", url: "https://y", enabled: true }]);
    expect(rows[0].platform).toBe("youtube");
    expect(rows.map((r) => r.platform).sort()).toEqual(SOCIAL_PLATFORMS.map((p) => p.key).sort());
  });
});

describe("payment logos", () => {
  it("shows all until chosen, then only the chosen ones, and none without card payments", () => {
    expect(visiblePaymentMarks({}, { cardEnabled: true })).toEqual(PAYMENT_MARKS);
    expect(visiblePaymentMarks({ paymentMarks: ["stripe", "visa"] }).map((m) => m.key)).toEqual(["visa", "stripe"]);
    expect(visiblePaymentMarks({ paymentMarks: [] })).toEqual([]);
    expect(visiblePaymentMarks({}, { cardEnabled: false })).toEqual([]);
  });
});
