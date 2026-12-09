// Pure tests for the BOGO rules (src/lib/bogo.js) and the engine's use of them (ActionExecutor). No database.
import { describe, it, expect } from "vitest";
import {
  computeBogo, normalizeBogoConfig, bogoBadge, bogoSummary, bogoExample, bogoNudgeText, countNoun, maxSets,
} from "@/lib/bogo";
import ActionExecutor from "@/lib/promotionEngine/ActionExecutor";

const JACKETS = "cat-jackets";
const CAPS = "cat-caps";
const jacket = (id, price, quantity = 1) => ({ productId: id, price, quantity, categories: [JACKETS] });
const cap = (quantity = 1, price = 40) => ({ productId: "cap", price, quantity, categories: [CAPS] });

const anyJackets = (extra = {}) => ({
  buyType: "category", buyTargetIds: [JACKETS], buyQty: 2,
  getType: "category", getTargetIds: [JACKETS], getQty: 1,
  discountType: "free", ...extra,
});
const giftCap = (extra = {}) => ({
  getMode: "gift", buyType: "category", buyTargetIds: [JACKETS], buyQty: 2,
  getTargetIds: ["cap"], getQty: 1, discountType: "free", ...extra,
});
const names = { categories: { [JACKETS]: "Jackets", [CAPS]: "Caps" }, products: { cap: "Cap", a: "Bomber Jacket" } };

describe("BOGO overlap fix (buy 2 get 1, same pool)", () => {
  const one = (n) => computeBogo([jacket("a", 100, n)], anyJackets());
  it("2 items: nothing free", () => { expect(one(2).discount).toBe(0); expect(one(2).freeUnits).toHaveLength(0); });
  it("3 items: 1 free", () => expect(one(3).discount).toBe(100));
  it("5 items: 1 free", () => expect(one(5).discount).toBe(100));
  it("6 items: 2 free (repeating)", () => expect(one(6).discount).toBe(200));
  it("6 items, once per order: 1 free", () => expect(computeBogo([jacket("a", 100, 6)], anyJackets({ repeat: false })).discount).toBe(100));
  it("9 items, max 2 free per order: 2 free", () => expect(computeBogo([jacket("a", 100, 9)], anyJackets({ maxFreeItems: 2 })).discount).toBe(200));
  it("legacy promotion (no new fields) repeats with the overlap fix", () => {
    const legacy = { buyType: "category", buyTargetIds: [JACKETS], buyQty: 2, getType: "category", getTargetIds: [JACKETS], getQty: 1, discountType: "free", mustBeSameProduct: false, useCheapest: true };
    expect(normalizeBogoConfig(legacy)).toMatchObject({ mode: "any", repeat: true, maxFreeValue: null, maxFreeItems: null, pick: "cheapest" });
    expect(computeBogo([jacket("a", 100, 2)], legacy).discount).toBe(0);
    expect(computeBogo([jacket("a", 100, 6)], legacy).discount).toBe(200);
  });
  it("maxSets counts units in both pools once", () => {
    expect(maxSets(0, 0, 2, 2, 1)).toBe(0);
    expect(maxSets(0, 0, 3, 2, 1)).toBe(1);
    expect(maxSets(2, 1, 0, 2, 1)).toBe(1);
    expect(maxSets(1, 0, 2, 2, 1)).toBe(1);
  });
});

describe("which item is free", () => {
  const cart = [jacket("a", 300), jacket("b", 250), jacket("c", 200)];
  it("cheapest (default): the $200 one", () => {
    const r = computeBogo(cart, anyJackets());
    expect(r.discount).toBe(200);
    expect(r.freeByLine).toEqual({ 2: 1 });
    expect(r.lineDiscounts).toEqual([0, 0, 200]);
  });
  it("most expensive: the $300 one", () => {
    const r = computeBogo(cart, anyJackets({ useCheapest: false }));
    expect(r.discount).toBe(300);
    expect(r.freeByLine).toEqual({ 0: 1 });
  });
  it("6 jackets, cheapest: the two cheapest are free", () => {
    const six = [jacket("a", 300, 2), jacket("b", 250, 2), jacket("c", 200, 2)];
    expect(computeBogo(six, anyJackets()).discount).toBe(400);
  });
  it("a unit only in the get pool is preferred at equal price (keeps buy units for the requirement)", () => {
    const cfg = { buyType: "category", buyTargetIds: [JACKETS], buyQty: 1, getType: "all", getQty: 1 };
    const r = computeBogo([jacket("a", 50), { productId: "t", price: 50, quantity: 1, categories: ["x"] }], cfg);
    expect(r.freeByLine).toEqual({ 1: 1 });
  });
});

describe("free item value cap and discount types", () => {
  const cart = [jacket("a", 300), jacket("b", 250), jacket("c", 200)];
  it("worth up to $150: only $150 off the $200 one", () => expect(computeBogo(cart, anyJackets({ maxFreeValue: 150 })).discount).toBe(150));
  it("cap above the price changes nothing", () => expect(computeBogo(cart, anyJackets({ maxFreeValue: 500 })).discount).toBe(200));
  it("50% off the free unit", () => expect(computeBogo(cart, anyJackets({ discountType: "percentage", discountValue: 50 })).discount).toBe(100));
  it("$30 off the free unit, never more than its price", () => {
    expect(computeBogo(cart, anyJackets({ discountType: "fixed", discountValue: 30 })).discount).toBe(30);
    expect(computeBogo(cart, anyJackets({ discountType: "fixed", discountValue: 999 })).discount).toBe(200);
  });
  it("percentage then cap", () => expect(computeBogo(cart, anyJackets({ discountType: "percentage", discountValue: 100, maxFreeValue: 120 })).discount).toBe(120));
});

describe("must be the same product", () => {
  const cfg = anyJackets({ mustBeSameProduct: true });
  it("buy 2 of A get the 3rd A free, any size", () => {
    const r = computeBogo([jacket("a", 300, 2), jacket("a", 280, 1)], cfg);
    expect(r.discount).toBe(280);
    expect(r.freeByLine).toEqual({ 1: 1 });
  });
  it("different products do not combine", () => expect(computeBogo([jacket("a", 300, 2), jacket("b", 250, 1)], cfg).discount).toBe(0));
  it("repeats per product, once per order picks one set", () => {
    const cart = [jacket("a", 300, 3), jacket("b", 100, 3)];
    expect(computeBogo(cart, cfg).discount).toBe(400);
    expect(computeBogo(cart, { ...cfg, repeat: false }).discount).toBe(100);
    expect(computeBogo(cart, { ...cfg, maxFreeItems: 1 }).discount).toBe(100);
  });
  it("nudges for the product closest to a set", () => {
    const r = computeBogo([jacket("a", 300, 2)], cfg);
    expect(r.nudge).toMatchObject({ kind: "same", need: 1, productId: "a" });
    expect(bogoNudgeText(cfg, r, names)).toBe("Add 1 more Bomber Jacket to get one free");
  });
});

describe("gift product", () => {
  it("not met: nothing free, no gift to add", () => {
    const r = computeBogo([jacket("a", 300)], giftCap());
    expect(r.discount).toBe(0);
    expect(r.giftsMissing).toBe(0);
    expect(r.nudge).toMatchObject({ kind: "buy", need: 1 });
    expect(bogoNudgeText(giftCap(), r, names)).toBe("Add 1 more jacket to get a free Cap");
  });
  it("met, gift not in cart: one gift to add", () => {
    const r = computeBogo([jacket("a", 300), jacket("b", 250)], giftCap());
    expect(r.discount).toBe(0);
    expect(r.giftsMissing).toBe(1);
  });
  it("met, gift in cart: the gift is free", () => {
    const r = computeBogo([jacket("a", 300), jacket("b", 250), cap()], giftCap());
    expect(r.discount).toBe(40);
    expect(r.freeByLine).toEqual({ 2: 1 });
    expect(r.giftsMissing).toBe(0);
  });
  it("buy requirement lost: the gift is charged again", () => {
    expect(computeBogo([jacket("a", 300), cap()], giftCap()).discount).toBe(0);
  });
  it("repeat: 4 jackets earn 2 gifts; once per order earns 1", () => {
    const four = [jacket("a", 300, 4), cap(1)];
    expect(computeBogo(four, giftCap()).giftsMissing).toBe(1);
    expect(computeBogo(four, giftCap({ repeat: false })).giftsMissing).toBe(0);
    expect(computeBogo([jacket("a", 300, 4), cap(2)], giftCap({ maxFreeItems: 1 })).discount).toBe(40);
  });
  it("a gift that is itself in the buy pool is not counted as bought too", () => {
    const cfg = giftCap({ getTargetIds: ["c"] }); // the gift is jacket c
    expect(computeBogo([jacket("a", 300), jacket("c", 200)], cfg).discount).toBe(0);
    expect(computeBogo([jacket("a", 300), jacket("c", 200)], cfg).giftsMissing).toBe(1);
    expect(computeBogo([jacket("a", 300), jacket("b", 250), jacket("c", 200)], cfg).discount).toBe(200);
  });
  it("cap on the gift's value", () => {
    expect(computeBogo([jacket("a", 300), jacket("b", 250), cap(1, 80)], giftCap({ maxFreeValue: 50 })).discount).toBe(50);
  });
});

describe("any item from another pool", () => {
  const cfg = { buyType: "category", buyTargetIds: [JACKETS], buyQty: 2, getType: "category", getTargetIds: [CAPS], getQty: 1 };
  it("2 jackets + 1 cap: the cap is free", () => expect(computeBogo([jacket("a", 300, 2), cap()], cfg).discount).toBe(40));
  it("2 jackets, no cap: nudge to add a cap", () => {
    const r = computeBogo([jacket("a", 300, 2)], cfg);
    expect(r.nudge).toMatchObject({ kind: "get", need: 1 });
    expect(bogoNudgeText(cfg, r, names)).toBe("Add 1 cap to get it free");
  });
  it("1 jacket + 1 cap: nudge to add a jacket", () => {
    const r = computeBogo([jacket("a", 300, 1), cap()], cfg);
    expect(bogoNudgeText(cfg, r, names)).toBe("Add 1 more jacket to get a cap free");
  });
});

describe("nudges and texts", () => {
  it("2 of 3 jackets: add 1 more to get the cheapest free", () => {
    const r = computeBogo([jacket("a", 300), jacket("b", 250)], anyJackets());
    expect(bogoNudgeText(anyJackets(), r, names)).toBe("Add 1 more jacket to get the cheapest one free");
  });
  it("3 jackets, repeating: add 3 more for another", () => {
    const r = computeBogo([jacket("a", 300, 3)], anyJackets());
    expect(bogoNudgeText(anyJackets(), r, names)).toBe("Add 3 more jackets to get another one free");
  });
  it("once per order used: no nudge", () => {
    expect(computeBogo([jacket("a", 300, 3)], anyJackets({ repeat: false })).nudge).toBe(null);
  });
  it("badges", () => {
    expect(bogoBadge(anyJackets(), names)).toBe("Buy 2, get 1 free");
    expect(bogoBadge(giftCap(), names)).toBe("Buy 2 jackets, get a free Cap");
    expect(bogoBadge(anyJackets({ discountType: "percentage", discountValue: 50 }), names)).toBe("Buy 2, get 1 50% off");
    expect(bogoBadge(anyJackets({ maxFreeValue: 150 }), names)).toBe("Buy 2, get 1 free (up to $150 off)");
  });
  it("summary", () => {
    expect(bogoSummary(anyJackets({ maxFreeValue: 150, maxFreeItems: 2 }), names))
      .toBe("Buy 2 items from Jackets, get the cheapest of 3 free (worth up to $150). Repeats: 6 items → 2 free, max 2 free per order.");
    expect(bogoSummary(anyJackets({ repeat: false }), names)).toMatch(/Once per order\.$/);
    expect(bogoSummary(giftCap(), names)).toMatch(/^Buy 2 items from Jackets, get Cap free\./);
  });
  it("worked example with real prices", () => {
    const catalog = [
      { _id: "a", name: "A", price: 300, categories: [JACKETS] },
      { _id: "b", name: "B", price: 250, categories: [JACKETS] },
      { _id: "c", name: "C", price: 200, categories: [JACKETS] },
      { _id: "cap", name: "Cap", price: 40, categories: [CAPS] },
    ];
    expect(bogoExample(anyJackets(), catalog, names)).toBe("Cart: $300 + $250 + $200 → the $200 one is free, customer pays $550.");
    expect(bogoExample(anyJackets({ maxFreeValue: 150 }), catalog, names)).toBe("Cart: $300 + $250 + $200 → $150 off the $200 one, customer pays $600.");
    expect(bogoExample(giftCap(), catalog, names)).toBe("Cart: $300 + $250 + Cap $40 → Cap is free, customer pays $550.");
  });
  it("countNoun", () => {
    expect(countNoun("Jackets", 1)).toBe("jacket");
    expect(countNoun("Accessories", 1)).toBe("accessories");
    expect(countNoun("Hoodies", 1)).toBe("hoody");
    expect(countNoun("Jeans", 1)).toBe("jeans");
  });
});

describe("ActionExecutor uses the same rules", () => {
  const promo = (cfg) => ({ title: "Buy 2 get 1 free", actions: [{ type: "bxgy", bxgyConfig: cfg }] });
  const cartOf = (items) => ({ items, subtotal: items.reduce((s, i) => s + i.price * i.quantity, 0) });
  it("2 jackets: no discount", () => {
    const res = ActionExecutor.execute(promo(anyJackets()), cartOf([jacket("a", 300), jacket("b", 250)]));
    expect(res.discountAmount).toBe(0);
    expect(res.bogo[0].nudge).toMatchObject({ kind: "both", need: 1 });
  });
  it("3 jackets: the cheapest free, on its own line", () => {
    const res = ActionExecutor.execute(promo(anyJackets()), cartOf([jacket("a", 300), jacket("b", 250), jacket("c", 200)]));
    expect(res.discountAmount).toBe(200);
    expect(res.lineDiscounts).toEqual([0, 0, 200]);
    expect(res.bogo[0]).toMatchObject({ freeUnits: 1, freeByLine: { 2: 1 } });
  });
  it("gift mode reports the gift to add", () => {
    const res = ActionExecutor.execute(promo(giftCap()), cartOf([jacket("a", 300), jacket("b", 250)]));
    expect(res.discountAmount).toBe(0);
    expect(res.bogo[0]).toMatchObject({ giftsMissing: 1 });
  });
});
