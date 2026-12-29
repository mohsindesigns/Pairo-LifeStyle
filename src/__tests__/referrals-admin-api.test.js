import { describe, it, expect, beforeEach, vi } from "vitest";

// Admin "Refer a Friend" routes with the referral service mocked: login + permission, allowed fields only,
// bad input, test emails only to the staff member's own address, audit log. No database is used.

let session = null;
const rate = vi.hoisted(() => ({ blocked: new Set() }));

vi.mock("next-auth", () => ({ default: () => () => {}, getServerSession: () => Promise.resolve(session) }));
vi.mock("@/app/api/auth/[...nextauth]/route", () => ({ authOptions: {} }));
vi.mock("@/lib/audit", () => ({ logAction: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/email", () => ({ isSmtpConfigured: () => true }));
vi.mock("@/lib/rateLimit", () => ({
  rateLimit: vi.fn(async (key) => ({ success: ![...rate.blocked].some((b) => key.includes(b)) })),
}));
vi.mock("@/lib/referrals/service", () => ({
  getReferralSettings: vi.fn(),
  saveReferralSettings: vi.fn(),
  referralOverview: vi.fn(),
  sendInviteForEmail: vi.fn(),
  sendTestInviteEmail: vi.fn(),
  sendTestRewardEmail: vi.fn(),
  setReferralCodeActive: vi.fn(),
}));

import * as service from "@/lib/referrals/service";
import { logAction } from "@/lib/audit";
import { GET, PUT } from "@/app/api/admin/marketing/referrals/route";
import { POST } from "@/app/api/admin/marketing/referrals/actions/route";

const STAFF_EMAIL = "owner@pairo-mail-test.com";
const superAdmin = { user: { id: "64b000000000000000000001", email: STAFF_EMAIL, name: "Owner", isStaff: true, role: { slug: "super-admin" } } };
const viewer = { user: { id: "64b000000000000000000002", email: "viewer@pairo-mail-test.com", isStaff: true, role: { slug: "support", permissions: { promotions: ["view"] } } } };
const noPerms = { user: { id: "64b000000000000000000003", email: "x@pairo-mail-test.com", isStaff: true, role: { slug: "writer", permissions: { blogs: ["view"] } } } };
const customer = { user: { id: "64b000000000000000000004", email: "c@pairo-mail-test.com", isStaff: false } };

const BASE = "http://localhost/api/admin/marketing/referrals";
const req = (url, method = "GET", body) =>
  new Request(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
const settings = {
  enabled: false, startFrom: null, delayDays: 14, friendPercent: 30, referrerPercent: 30, rewardWhen: "delivered", rewardValidDays: 90,
  friendMinPurchase: 0, emailSubject: "Hi {firstName}", emailHeading: "Give 30%", emailBody: "Code {code}", rewardEmailSubject: "Thanks",
  rewardEmailBody: "Your {percent}% code {code}", updatedAt: new Date("2026-12-01"), updatedBy: "secret-staff-id", _id: "x", __v: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  rate.blocked.clear();
  session = superAdmin;
  service.getReferralSettings.mockResolvedValue({ ...settings });
  service.saveReferralSettings.mockImplementation(async (patch) => ({ ...settings, ...patch, startFrom: patch.enabled ? new Date() : null }));
  service.referralOverview.mockResolvedValue({
    stats: { invitesSent: 2, codesUsed: 1, conversionsPending: 1, rewardsIssued: 0, revenueFromReferrals: 120 },
    invites: [{ _id: "i1", referrerEmail: "a@b.com", firstName: "A", code: "REF-ABC234", discountId: "64b0000000000000000000aa", status: "sent", sentAt: new Date(), uses: 1, rewards: 0, active: true, internalNote: "hidden" }],
    conversions: [{ _id: "c1", code: "REF-ABC234", referrerEmail: "a@b.com", friendOrderNumber: "1001", friendEmail: "f@b.com", orderTotal: 120, status: "pending", secret: "hidden" }],
    total: 1,
  });
  service.sendInviteForEmail.mockResolvedValue({ status: "sent", code: "REF-ABC234", messageId: "<m@x>" });
  service.sendTestInviteEmail.mockResolvedValue({ sent: true });
  service.sendTestRewardEmail.mockResolvedValue({ sent: true });
  service.setReferralCodeActive.mockResolvedValue({ ok: true });
});

describe("login and permission", () => {
  it("401 when logged out or not staff, on every route", async () => {
    for (const s of [null, customer]) {
      session = s;
      expect((await GET(req(BASE))).status).toBe(401);
      expect((await PUT(req(BASE, "PUT", { enabled: true }))).status).toBe(401);
      expect((await POST(req(`${BASE}/actions`, "POST", { action: "test-invite" }))).status).toBe(401);
    }
    expect(service.saveReferralSettings).not.toHaveBeenCalled();
    expect(service.sendTestInviteEmail).not.toHaveBeenCalled();
  });

  it("403 without the Coupons permission", async () => {
    session = noPerms;
    expect((await GET(req(BASE))).status).toBe(403);
    expect((await PUT(req(BASE, "PUT", { enabled: true }))).status).toBe(403);
    expect((await POST(req(`${BASE}/actions`, "POST", { action: "resend", email: "a@b.com" }))).status).toBe(403);
  });

  it("promotions.view can look but not change anything", async () => {
    session = viewer;
    expect((await GET(req(BASE))).status).toBe(200);
    expect((await PUT(req(BASE, "PUT", { enabled: true }))).status).toBe(403);
    for (const action of ["resend", "send-now", "disable-code", "enable-code", "test-invite", "test-reward"]) {
      expect((await POST(req(`${BASE}/actions`, "POST", { action, email: "a@b.com", discountId: "64b0000000000000000000aa" }))).status).toBe(403);
    }
    expect(service.saveReferralSettings).not.toHaveBeenCalled();
    expect(service.sendInviteForEmail).not.toHaveBeenCalled();
    expect(service.setReferralCodeActive).not.toHaveBeenCalled();
  });
});

describe("GET", () => {
  it("returns settings and lists with only the needed fields", async () => {
    const res = await GET(req(`${BASE}?search=%20abc%20&page=2&limit=500`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(service.referralOverview).toHaveBeenCalledWith({ search: "abc", page: 2, limit: 100 });
    expect(body.settings.friendPercent).toBe(30);
    expect(body.settings).not.toHaveProperty("updatedBy");
    expect(body.settings).not.toHaveProperty("_id");
    expect(body.overview.stats.invitesSent).toBe(2);
    expect(body.overview.invites[0]).not.toHaveProperty("internalNote");
    expect(body.overview.invites[0].code).toBe("REF-ABC234");
    expect(body.overview.conversions[0]).not.toHaveProperty("secret");
    expect(body.smtpConfigured).toBe(true);
  });

  it("hides internal errors", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    service.referralOverview.mockRejectedValueOnce(new Error("Mongo exploded at host 10.0.0.1"));
    const res = await GET(req(BASE));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("Something went wrong. Please try again.");
    spy.mockRestore();
  });
});

describe("PUT settings", () => {
  it("passes only allowed fields to the service and logs the change", async () => {
    const res = await PUT(req(BASE, "PUT", {
      enabled: true, delayDays: "21", friendPercent: 25, rewardWhen: "paid", emailBody: "Hello {firstName}",
      startFrom: "2020-01-01", updatedBy: "someone", isActive: true, $where: "1", __proto__x: 1,
    }));
    expect(res.status).toBe(200);
    const [patch, staff] = service.saveReferralSettings.mock.calls[0];
    expect(patch).toEqual({ enabled: true, delayDays: 21, friendPercent: 25, rewardWhen: "paid", emailBody: "Hello {firstName}" });
    expect(staff).toEqual({ id: superAdmin.user.id, name: "Owner", email: STAFF_EMAIL });
    const body = await res.json();
    expect(body.settings.enabled).toBe(true);
    expect(logAction).toHaveBeenCalledTimes(1);
    const [, , action, resource, details] = logAction.mock.calls[0];
    expect(action).toBe("UPDATE_REFERRAL_SETTINGS");
    expect(resource).toBe("referrals");
    expect(details.message).toBe("Refer a Friend switched ON");
    expect(details.before.enabled).toBe(false);
    expect(details.after.enabled).toBe(true);
  });

  it.each([
    [{ enabled: "yes" }],
    [{ friendPercent: 0 }],
    [{ friendPercent: 95 }],
    [{ referrerPercent: 12.5 }],
    [{ delayDays: 0 }],
    [{ delayDays: 400 }],
    [{ rewardValidDays: -1 }],
    [{ friendMinPurchase: "abc" }],
    [{ rewardWhen: "shipped" }],
    [{ emailSubject: 5 }],
    [{ emailBody: "x".repeat(5001) }],
    [{ startFrom: "2020-01-01" }],
    [{}],
  ])("400 for bad input %j", async (bad) => {
    const res = await PUT(req(BASE, "PUT", bad));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBeTruthy();
    expect(service.saveReferralSettings).not.toHaveBeenCalled();
    expect(logAction).not.toHaveBeenCalled();
  });

  it("400 for a body that is not a JSON object", async () => {
    for (const raw of ["not json", "[1,2]", "null", ""]) {
      expect((await PUT(req(BASE, "PUT", raw))).status).toBe(400);
    }
  });

  it("keeps a friendly service validation message (4xx)", async () => {
    service.saveReferralSettings.mockRejectedValueOnce(Object.assign(new Error("Friend's discount must be 1-90."), { status: 400 }));
    const res = await PUT(req(BASE, "PUT", { friendPercent: 30 }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Friend's discount must be 1-90.");
  });

  it("429 when rate limited", async () => {
    rate.blocked.add(":save:");
    expect((await PUT(req(BASE, "PUT", { enabled: true }))).status).toBe(429);
    expect(service.saveReferralSettings).not.toHaveBeenCalled();
  });
});

describe("POST actions", () => {
  const post = (body) => POST(req(`${BASE}/actions`, "POST", body));

  it("test emails go to the logged-in staff's own email, never one from the request", async () => {
    const res = await post({ action: "test-invite", to: "victim@else.com", email: "victim@else.com" });
    expect(res.status).toBe(200);
    expect(service.sendTestInviteEmail).toHaveBeenCalledWith(STAFF_EMAIL);
    expect((await res.json()).to).toBe(STAFF_EMAIL);
    const r2 = await post({ action: "test-reward", to: "victim@else.com" });
    expect(r2.status).toBe(200);
    expect(service.sendTestRewardEmail).toHaveBeenCalledWith(STAFF_EMAIL);
    expect(logAction.mock.calls.map((c) => c[2])).toEqual(["REFERRAL_TEST_INVITE", "REFERRAL_TEST_REWARD"]);
  });

  it("400 when the staff account has no email for a test", async () => {
    session = { user: { ...superAdmin.user, email: "" } };
    expect((await post({ action: "test-invite" })).status).toBe(400);
    expect(service.sendTestInviteEmail).not.toHaveBeenCalled();
  });

  it("test emails are rate limited", async () => {
    rate.blocked.add(":test:m:");
    expect((await post({ action: "test-invite" })).status).toBe(429);
    expect(service.sendTestInviteEmail).not.toHaveBeenCalled();
  });

  it("resend forces, send-now doesn't; audit log has no full email", async () => {
    let res = await post({ action: "resend", email: "  Alice@Example.com " });
    expect(res.status).toBe(200);
    expect(service.sendInviteForEmail).toHaveBeenLastCalledWith("alice@example.com", { force: true, staff: expect.objectContaining({ id: superAdmin.user.id }) });
    const body = await res.json();
    expect(body).toEqual({ ok: true, status: "sent", code: "REF-ABC234" });
    res = await post({ action: "send-now", email: "bob@example.com" });
    expect(res.status).toBe(200);
    expect(service.sendInviteForEmail).toHaveBeenLastCalledWith("bob@example.com", { force: false, staff: expect.any(Object) });
    const [first, second] = logAction.mock.calls;
    expect(first[2]).toBe("REFERRAL_RESEND_INVITE");
    expect(second[2]).toBe("REFERRAL_SEND_INVITE");
    expect(JSON.stringify(first[4])).not.toContain("alice@example.com");
    expect(first[4].customer).toBe("al***@example.com");
  });

  it("disable / enable a code", async () => {
    const id = "64b0000000000000000000aa";
    let res = await post({ action: "disable-code", discountId: id });
    expect(res.status).toBe(200);
    expect(service.setReferralCodeActive).toHaveBeenLastCalledWith(id, false, expect.objectContaining({ id: superAdmin.user.id }));
    res = await post({ action: "enable-code", discountId: id });
    expect(service.setReferralCodeActive).toHaveBeenLastCalledWith(id, true, expect.any(Object));
    expect(logAction.mock.calls.map((c) => [c[2], c[5]])).toEqual([["REFERRAL_CODE_DISABLED", id], ["REFERRAL_CODE_ENABLED", id]]);
  });

  it.each([
    [{ action: "delete-everything" }],
    [{}],
    [{ action: "resend" }],
    [{ action: "resend", email: "not-an-email" }],
    [{ action: "send-now", email: { $ne: null } }],
    [{ action: "disable-code", discountId: "abc" }],
    [{ action: "enable-code", discountId: { $gt: "" } }],
  ])("400 for bad input %j", async (bad) => {
    const res = await post(bad);
    expect(res.status).toBe(400);
    expect(service.sendInviteForEmail).not.toHaveBeenCalled();
    expect(service.setReferralCodeActive).not.toHaveBeenCalled();
    expect(logAction).not.toHaveBeenCalled();
  });

  it("a 404 from the service keeps its message; a crash is generic", async () => {
    service.setReferralCodeActive.mockRejectedValueOnce(Object.assign(new Error("That referral code was not found."), { status: 404 }));
    let res = await post({ action: "disable-code", discountId: "64b0000000000000000000ab" });
    expect(res.status).toBe(404);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    service.sendInviteForEmail.mockRejectedValueOnce(new Error("SMTP password wrong for user x"));
    res = await post({ action: "resend", email: "a@b.com" });
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("Something went wrong. Please try again.");
    spy.mockRestore();
  });
});
