import { describe, it, expect } from "vitest";
import FlatRateProvider from "@/services/shipping/providers/FlatRateProvider";
import { isEligible } from "@/services/shipping/MethodEligibility";

const flat = (settings) => ({ name: "Standard", provider: "FLAT_RATE", status: "Active", settings });

describe("Flat rate: extra cost per item", () => {
  it("charges the base cost alone without a per-item cost", () => {
    expect(FlatRateProvider.calculate(flat({ cost: 9.99 }), { totalQuantity: 4 }).cost).toBe(9.99);
  });
  it("adds the per-item cost for every item after the first", () => {
    expect(FlatRateProvider.calculate(flat({ cost: 10, perItemCost: 2 }), { totalQuantity: 1 }).cost).toBe(10);
    expect(FlatRateProvider.calculate(flat({ cost: 10, perItemCost: 2 }), { totalQuantity: 3 }).cost).toBe(14);
  });
  it("rounds to cents", () => {
    expect(FlatRateProvider.calculate(flat({ cost: 0.1, perItemCost: 0.2 }), { totalQuantity: 2 }).cost).toBe(0.3);
  });
  it("ignores a missing quantity or a negative per-item cost", () => {
    expect(FlatRateProvider.calculate(flat({ cost: 5, perItemCost: 2 }), {}).cost).toBe(5);
    expect(FlatRateProvider.calculate(flat({ cost: 5, perItemCost: -2 }), { totalQuantity: 3 }).cost).toBe(5);
  });
});

describe("Method conditions set on the Shipping screen", () => {
  const method = (conditions) => ({ ...flat({ cost: 5 }), conditions });
  it("offers a method with no conditions for every order", () => {
    expect(isEligible(method([]), { subtotal: 0, totalQuantity: 0 })).toBe(true);
  });
  it("order subtotal is at least", () => {
    const m = method([{ type: "subtotal", operator: ">=", value: 100 }]);
    expect(isEligible(m, { subtotal: 99.99, totalQuantity: 1 })).toBe(false);
    expect(isEligible(m, { subtotal: 100, totalQuantity: 1 })).toBe(true);
  });
  it("every condition must be met", () => {
    const m = method([
      { type: "subtotal", operator: ">=", value: 50 },
      { type: "quantity", operator: "<=", value: 5 },
    ]);
    expect(isEligible(m, { subtotal: 60, totalQuantity: 5 })).toBe(true);
    expect(isEligible(m, { subtotal: 60, totalQuantity: 6 })).toBe(false);
    expect(isEligible(m, { subtotal: 40, totalQuantity: 2 })).toBe(false);
  });
});

describe("Conditions as the Shipping screen saves them", async () => {
  const { validateConditions, cleanConditions, normalizeMethodSettings } = await import("@/app/admin/settings/shipping/methodSettings");
  it("accepts subtotal / item-count conditions and stores numbers", () => {
    expect(validateConditions([{ type: "subtotal", operator: ">=", value: "100" }])).toBeNull();
    expect(cleanConditions([{ type: "quantity", operator: "<=", value: "5" }])).toEqual([{ type: "quantity", operator: "<=", value: 5 }]);
  });
  it("refuses blank, negative or fractional item counts and unknown comparisons", () => {
    expect(validateConditions([{ type: "subtotal", operator: ">=", value: "" }])).toMatch(/zero or more/);
    expect(validateConditions([{ type: "subtotal", operator: ">=", value: -1 }])).toMatch(/zero or more/);
    expect(validateConditions([{ type: "quantity", operator: ">=", value: 1.5 }])).toMatch(/whole number/);
    expect(validateConditions([{ type: "subtotal", operator: "~", value: 1 }])).toMatch(/unknown/);
    expect(validateConditions("x")).toMatch(/list/);
  });
  it("saves the per-item cost as a number, and drops it when blank", () => {
    expect(normalizeMethodSettings("FLAT_RATE", { cost: "10", perItemCost: "2.5" }).settings).toEqual({ cost: 10, perItemCost: 2.5 });
    expect(normalizeMethodSettings("FLAT_RATE", { cost: "10", perItemCost: "" }).settings).toEqual({ cost: 10 });
    expect(normalizeMethodSettings("FLAT_RATE", { cost: "10", perItemCost: "-1" }).error).toMatch(/negative/);
  });
});
