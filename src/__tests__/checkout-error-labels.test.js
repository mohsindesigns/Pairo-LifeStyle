import { describe, it, expect } from "vitest";
import { paymentLabel, CHECKOUT_ERROR_REASONS, BROWSER_REASONS } from "@/lib/checkoutErrors";
import { ERROR_REASON_FILTERS } from "@/app/api/admin/abandoned-carts/listQuery";

describe("checkout error labels", () => {
  it("names Pairo's payment methods as staff know them", () => {
    expect(paymentLabel({ paymentMethod: "cod" })).toBe("Cash on Delivery");
    expect(paymentLabel({ paymentMethod: "card" })).toBe("Card");
    expect(paymentLabel({ paymentMethod: "cod", expectedFree: true })).toBe("Free order");
    expect(paymentLabel({})).toBe("");
  });

  it("the browser may only report the reasons the server never sees", () => {
    expect(BROWSER_REASONS).toEqual(["form", "security", "connection"]);
    for (const r of BROWSER_REASONS) expect(CHECKOUT_ERROR_REASONS[r]).toBeTruthy();
  });

  it("the admin reason filter covers every recorded reason", () => {
    expect([...ERROR_REASON_FILTERS].sort()).toEqual(Object.keys(CHECKOUT_ERROR_REASONS).sort());
  });
});
