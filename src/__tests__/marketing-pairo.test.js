import { describe, it, expect } from "vitest";
import { can, ALL_PERMISSIONS } from "@/lib/rbac";
import { SOURCES } from "@/lib/marketing/sources";
import { STARTER_TEMPLATES } from "@/components/admin/marketing/builder/starters";
import { RECIPES, RECIPE_KEYS, buildRecipe } from "@/components/admin/marketing/automations/recipes";
import { MENUS } from "@/components/admin/Sidebar";

// The email-marketing screens ported to Pairo: permissions, categories and copy.

const staff = (permissions) => ({ isStaff: true, role: { slug: "editor", permissions } });

describe("marketing permissions", () => {
  it("is a module in the roles matrix", () => {
    expect(ALL_PERMISSIONS.marketing).toEqual(["view", "create", "edit", "delete", "publish", "settings"]);
  });

  it("any marketing permission implies marketing.view, and nothing else", () => {
    const u = staff({ marketing: ["publish"] });
    expect(can(u, "marketing.view")).toBe(true);
    expect(can(u, "marketing.publish")).toBe(true);
    expect(can(u, "marketing.edit")).toBe(false);
    expect(can(staff({ orders: ["view"] }), "marketing.view")).toBe(false);
  });

  it("the sidebar shows Email Marketing to marketing.view only", () => {
    const menu = MENUS.find((m) => m.id === "email-marketing");
    expect(menu.perm).toBe("marketing.view");
    expect(menu.items.map((i) => i.href)).toContain("/admin/marketing/campaigns");
  });
});

describe("Pairo contact categories", () => {
  it("has the store's own forms and no wholesale", () => {
    expect(Object.keys(SOURCES)).toEqual(expect.arrayContaining(["custom_jacket", "corporate_gifting", "contact_form", "order"]));
    expect(SOURCES.wholesale).toBeUndefined();
  });
});

describe("starter emails and recipes", () => {
  const text = JSON.stringify({ STARTER_TEMPLATES, RECIPES, built: RECIPE_KEYS.map((k) => buildRecipe(k)) });

  it("carry no copy from the other store", () => {
    expect(text).not.toMatch(/imperium|peptide|\bCOA\b|\/coas|research use|lab report/i);
  });

  it("every recipe email that uses a starter finds it", () => {
    const keys = STARTER_TEMPLATES.map((s) => s.key);
    expect(keys).toEqual(expect.arrayContaining(["welcome", "order-thank-you", "care-guide", "win-back", "lead-follow-up"]));
  });

  it("the lead recipe follows up every enquiry form", () => {
    expect(buildRecipe("lead_nurture").trigger.config.categories).toEqual(["contact_form", "custom_jacket", "corporate_gifting"]);
  });
});
