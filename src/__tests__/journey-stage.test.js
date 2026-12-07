import { describe, it, expect } from "vitest";
import { cartStop, cartScopedEvents, journeyProgress, progressSentence, leftSiteLine, stopQuery, STOP_FILTERS } from "@/lib/journeyStage";

const at = (m) => new Date(Date.UTC(2026, 11, 1, 21, m));
const cart = (over = {}) => ({
  status: "active",
  items: [{ name: "BPC-157", quantity: 2, price: 89 }],
  contact: { email: "dana@example.com" },
  shippingAddress: { street: "410 Harbor Way", city: "Tampa", state: "FL" },
  createdAt: at(58), updatedAt: at(62),
  ...over,
});


describe("cartStop (the carts list)", () => {
  it("entered shipping but never paid → stopped at Payment", () => {
    expect(cartStop(cart())).toMatchObject({ short: "Payment", index: 4, error: false, line: "Entered shipping, never paid" });
  });
  it("a declined card → Payment, on an error", () => {
    const c = cart({ errorCount: 2, lastError: { reason: "card_declined" } });
    expect(cartStop(c)).toMatchObject({ short: "Payment", error: true, line: "Pressed Pay, card declined" });
  });
  it("email only → Shipping; nothing entered → Checkout; empty cart → Cart", () => {
    expect(cartStop(cart({ shippingAddress: {} }))).toMatchObject({ short: "Shipping", line: "Gave email, no address" });
    expect(cartStop(cart({ contact: {}, shippingAddress: {} })).short).toBe("Checkout");
    expect(cartStop(cart({ items: [] })).short).toBe("Cart");
  });
  it("recovered → Ordered", () => {
    const c = cart({ status: "recovered", createdAt: new Date("2026-11-29T19:02:00"), updatedAt: new Date("2026-11-30T08:20:00") });
    expect(cartStop(c)).toMatchObject({ short: "Ordered", ordered: true, line: "Came back next day" });
  });
  it("has a list filter for each stop it can give", () => {
    for (const k of STOP_FILTERS) expect(stopQuery(k)).toBeTruthy();
    expect(stopQuery("nope")).toBeNull();
  });
});

describe("journeyProgress (the drawer)", () => {
  const events = [
    { name: "view_item", createdAt: at(55) },
    { name: "add_to_cart", createdAt: at(57) },
    { name: "begin_checkout", createdAt: at(58) },
    { name: "field_interaction", fieldName: "email", filled: true, createdAt: at(59) },
    { name: "field_interaction", fieldName: "street", filled: true, createdAt: at(60) },
    { name: "checkout_choice", label: "Payment method", variant: "Card", createdAt: at(61) },
  ];

  it("filled shipping, chose Card, never pressed Pay", () => {
    const p = journeyProgress(events, cart());
    expect(p).toMatchObject({ index: 4, ordered: false, error: false, pressedPay: false, payment: "Card" });
    expect(p.times.slice(0, 4).every(Boolean)).toBe(true);
    const text = progressSentence(p).map((x) => x.text).join("");
    expect(text).toBe("Entered the shipping address, chose Card, then left without pressing Pay. No error was shown.");
    expect(leftSiteLine(p, "/checkout")).toBe("on the payment step. Pay was never pressed.");
  });

  it("a purchase makes it Ordered", () => {
    const p = journeyProgress([...events, { name: "purchase", createdAt: at(63) }], cart());
    expect(p).toMatchObject({ index: 5, ordered: true });
  });

  it("a checkout error is shown as the reason", () => {
    const c = cart({ checkoutErrors: [{ at: at(62), reason: "card_declined", method: "Card", message: "Your card was declined." }] });
    const p = journeyProgress(events, c);
    expect(p).toMatchObject({ index: 4, error: true, pressedPay: true });
    expect(progressSentence(p).map((x) => x.text).join("")).toBe("Pressed Pay with Card, then stopped after card declined: “Your card was declined.”");
  });

  it("without a cart: browsing only, added to cart, gave an email", () => {
    expect(journeyProgress([{ name: "view_item", createdAt: at(1) }]).index).toBe(1);
    expect(journeyProgress(events.slice(0, 2)).index).toBe(2);
    expect(journeyProgress(events.slice(0, 4)).index).toBe(3);
    expect(journeyProgress([]).index).toBe(0);
  });
});

describe("cartScopedEvents (a cart's own story)", () => {
  it("an order from another visit does not make the cart converted", () => {
    const earlier = [
      { name: "view_item", createdAt: new Date(Date.UTC(2026, 11, 1, 0, 28)) },
      { name: "purchase", createdAt: new Date(Date.UTC(2026, 11, 1, 22, 8)) },
    ];
    const visit = [
      { name: "begin_checkout", createdAt: new Date(Date.UTC(2026, 11, 3, 18, 39)) },
      { name: "field_interaction", fieldName: "street", filled: true, createdAt: new Date(Date.UTC(2026, 11, 3, 18, 40)) },
    ];
    const c = cart({ analyticsSessionId: "s-cart", createdAt: new Date(Date.UTC(2026, 11, 3, 18, 39)), updatedAt: new Date(Date.UTC(2026, 11, 3, 18, 40)) });
    const sessions = [{ sessionId: "s-cart", startedAt: new Date(Date.UTC(2026, 11, 3, 18, 29)) }, { sessionId: "s-old", startedAt: new Date(Date.UTC(2026, 11, 1, 0, 20)) }];
    const scoped = cartScopedEvents([...earlier, ...visit], c, sessions);
    expect(scoped.map((e) => e.name)).toEqual(["begin_checkout", "field_interaction"]);
    const p = journeyProgress(scoped, c);
    expect(p).toMatchObject({ ordered: false, index: 4 });
    expect(p.times[0]).toBeNull(); // the 12:28 AM view from another day is not this cart's
  });
  it("a recovered cart is converted", () => {
    const c = cart({ status: "recovered" });
    expect(journeyProgress(cartScopedEvents([], c, []), c).ordered).toBe(true);
  });
});
