import { describe, it, expect } from "vitest";
import { resolveEmailText, cleanEmailText, EMAIL_TEXTS } from "@/lib/emailText";
import { cookieConsentText, cleanCookieConsent, COOKIE_CONSENT_DEFAULTS } from "@/lib/cookieConsentText";

describe("email wording", () => {
  it("keeps the old wording by default", () => {
    const w = resolveEmailText({}, "orderConfirmation", { name: "Sarah", orderNumber: "PAI-1" });
    expect(w.subject).toBe("Order Confirmed: #PAI-1");
    expect(w.heading).toBe("Thank You For Your Order");
    expect(w.intro).toBe("Hi Sarah, your order <strong>#PAI-1</strong> has been confirmed and is being prepared for dispatch.");
  });

  it("uses saved wording, fills placeholders and escapes HTML", () => {
    const saved = { shipment: { subject: "{name}, it's coming", intro: "<b>Hey</b> {name}\n**soon**" } };
    const w = resolveEmailText(saved, "shipment", { name: "<Sam>", orderNumber: "1", withCarrier: "" });
    expect(w.subject).toBe("<Sam>, it's coming");
    expect(w.heading).toBe("Your Order Is On Its Way");
    expect(w.intro).toBe("&lt;b&gt;Hey&lt;&#x2F;b&gt; &lt;Sam&gt;<br/><strong>soon</strong>");
  });

  it("stores only known emails and fields", () => {
    expect(cleanEmailText({ shipment: { subject: "  x  ", evil: "y", heading: "  " }, nope: { subject: "z" } }))
      .toEqual({ shipment: { subject: "x" } });
  });

  it("every email has a subject and heading by default", () => {
    for (const e of EMAIL_TEXTS) {
      expect(e.defaults.subject).toBeTruthy();
      expect(e.defaults.heading).toBeTruthy();
    }
  });
});

describe("cookie banner wording", () => {
  it("falls back to the defaults", () => {
    expect(cookieConsentText({ title: " ", acceptLabel: "OK" })).toEqual({ ...COOKIE_CONSENT_DEFAULTS, acceptLabel: "OK" });
    expect(cleanCookieConsent({ title: " Hi ", other: "x" })).toEqual({ title: "Hi" });
  });
});
