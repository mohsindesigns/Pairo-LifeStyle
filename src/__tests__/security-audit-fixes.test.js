import { describe, it, expect } from "vitest";
import { sanitizeRichHtml, isSafeUrl } from "@/lib/richHtml";
import { permissionsBeyond, knownPermissions } from "@/lib/rbac";
import { hashToken, newEmailToken, tokenMatch } from "@/lib/authTokens";
import { orderTrackingKey, isValidOrderTrackingKey, orderTrackingPath } from "@/lib/orderAccess";
import { isPublicHttpUrl } from "@/lib/ssrfGuard";
import { artworkKind } from "@/lib/artworkFile";
import { getClientIp } from "@/lib/rateLimit";
import { customerOrderView } from "@/lib/customerOrderView";
import { maskBankNumber, isMaskedBankNumber } from "@/models/Affiliate";

describe("rich HTML sanitizer", () => {
  const payloads = [
    "<svg/onload=alert(1)>", '<img src="x" onerror="alert(1)">', '<a href="&#106;avascript:alert(1)">a</a>',
    '<a href="java\tscript:alert(1)">b</a>', "<script>alert(1)</script>", '<iframe src="//evil"></iframe>',
    '<math><mi xlink:href="javascript:1">x</mi></math>', '<img src="data:image/svg+xml,<svg onload=1>">',
    '<div style="background:url(javascript:1)">s</div>', '<base href="//evil">', "<<script>script>alert(1)<</script>/script>",
  ];
  it.each(payloads)("neutralises %s", (html) => {
    const out = sanitizeRichHtml(html);
    expect(out).not.toMatch(/<script|<svg|<iframe|<math|<base|\son\w+=|javascript:|data:image\/svg/i);
  });
  it("keeps ordinary formatting", () => {
    expect(sanitizeRichHtml('<h2>Care</h2><p>Use <strong>leather</strong> balm. <a href="/care">More</a></p><ul><li>One</li></ul>'))
      .toBe('<h2>Care</h2><p>Use <strong>leather</strong> balm. <a href="/care">More</a></p><ul><li>One</li></ul>');
    expect(sanitizeRichHtml('<a href="https://x.com" target="_blank">x</a>')).toContain('rel="noopener noreferrer"');
    expect(sanitizeRichHtml("<p>open <b>bold")).toBe("<p>open <b>bold</b></p>");
  });
  it("allows only web, mail and phone links", () => {
    expect(isSafeUrl("https://a.b")).toBe(true);
    expect(isSafeUrl("/x")).toBe(true);
    expect(isSafeUrl("mailto:a@b.c")).toBe(true);
    expect(isSafeUrl("JaVa\nScRipt:alert(1)")).toBe(false);
    expect(isSafeUrl("data:text/html,x")).toBe(false);
  });
});

describe("role escalation", () => {
  const editor = { role: { slug: "editor", permissions: { staff: ["view", "create", "edit"], products: ["view"] } } };
  it("refuses a role with permissions the actor lacks", () => {
    expect(permissionsBeyond(editor, { permissions: { staff: ["manage_roles"] } })).toEqual(["staff.manage_roles"]);
    expect(permissionsBeyond(editor, { slug: "super-admin" }).length).toBeGreaterThan(0);
    expect(permissionsBeyond(editor, { permissions: { products: ["view"], staff: ["view"] } })).toEqual([]);
    expect(permissionsBeyond({ role: { slug: "super-admin" } }, { slug: "super-admin" })).toEqual([]);
  });
  it("drops permission keys the dashboard doesn't know", () => {
    expect(knownPermissions({ products: ["view", "nuke"], made_up: ["view"], staff: "view" })).toEqual({ products: ["view"] });
  });
});

describe("one-time tokens and tracking links", () => {
  it("stores only the hash, and matches old plain tokens too", () => {
    const { token, hash } = newEmailToken();
    expect(hash).toBe(hashToken(token));
    expect(hash).not.toBe(token);
    expect(tokenMatch(token).$in).toEqual([hash, token]);
  });
  it("tracking keys are tied to the order", () => {
    const id = "66f0c1aa22bb33cc44dd55ee";
    const key = orderTrackingKey(id);
    expect(isValidOrderTrackingKey(id, key)).toBe(true);
    expect(isValidOrderTrackingKey("66f0c1aa22bb33cc44dd55ef", key)).toBe(false);
    expect(isValidOrderTrackingKey(id, "")).toBe(false);
    expect(orderTrackingPath(id)).toBe(`/order-tracking/${id}?k=${key}`);
  });
});

describe("requests from outside", () => {
  it("takes the visitor IP the proxy set, not one the client typed", () => {
    expect(getClientIp(new Headers({ "x-forwarded-for": "1.1.1.1, 203.0.113.9" }))).toBe("203.0.113.9");
    expect(getClientIp(new Headers({ "x-forwarded-for": "1.1.1.1", "x-real-ip": "198.51.100.4" }))).toBe("198.51.100.4");
    expect(getClientIp({ headers: { "x-forwarded-for": "9.9.9.9, 5.5.5.5" } })).toBe("5.5.5.5");
  });
  it("never fetches internal addresses", async () => {
    for (const u of ["http://169.254.169.254/latest", "http://127.0.0.1/", "http://localhost/", "http://10.1.2.3/", "http://[::1]/", "file:///etc/passwd"]) {
      expect(await isPublicHttpUrl(u), u).toBe(false);
    }
  });
  it("artwork uploads are checked by their contents", () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect(artworkKind(png, ".png")).toBe(".png");
    expect(artworkKind(png, ".svg")).toBe(".png");
    expect(artworkKind(Buffer.from("%PDF-1.7 ....."), ".ai")).toBe(".ai");
    expect(artworkKind(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5"/></svg>'), ".svg")).toBe(".svg");
    expect(artworkKind(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), ".svg")).toBeNull();
    expect(artworkKind(Buffer.from('<svg onload="alert(1)"></svg>'), ".svg")).toBeNull();
    expect(artworkKind(Buffer.from("<html><script>x</script></html>"), ".png")).toBeNull();
  });
});

describe("what customers and affiliates are sent", () => {
  it("an order in My Account has no staff or payment internals", () => {
    const view = customerOrderView({
      orderNumber: "PAI-1", adminNotes: "vip", appliedPromotions: [{ rulesSnapshot: 1 }], idempotencyKey: "pai_x",
      payment: { method: "Card", status: "Paid", stripePaymentIntentId: "pi_1", stripeChargeId: "ch_1" },
      customer: { email: "a@b.c", ipAddress: "1.2.3.4", userId: "u1" },
      refunds: [{ status: "Completed", receiptNumber: "R1", amounts: { total: 5 }, reviewNote: "fraud?", requestedBy: "Jane" }],
      timeline: [{ message: "Shipped" }, { message: "internal", staffOnly: true }],
    });
    const text = JSON.stringify(view);
    expect(text).not.toMatch(/vip|rulesSnapshot|pai_x|pi_1|ch_1|1\.2\.3\.4|fraud|Jane|internal/);
    expect(view.refunds).toEqual([{ receiptNumber: "R1", amounts: { total: 5 }, completedAt: undefined }]);
  });
  it("bank numbers are shown masked, and a masked value means unchanged", () => {
    expect(maskBankNumber("GB33BUKB20201555555555")).toBe("•••• 5555");
    expect(isMaskedBankNumber("•••• 5555")).toBe(true);
    expect(isMaskedBankNumber("GB33")).toBe(false);
  });
});
