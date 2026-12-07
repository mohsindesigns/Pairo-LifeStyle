/**
 * FlatRateProvider
 * 
 * Charges a fixed shipping cost regardless of cart contents.
 * Provider settings shape:
 *   { cost: Number, perItemCost?: Number, currency: String }
 */

const FlatRateProvider = {
  /**
   * @param {object} method - ShippingMethod document
   * @param {object} cart   - { subtotal, items, totalQuantity, totalWeight }
   * @returns {{ cost: number, label: string }}
   */
  calculate(method, cart) {
    // Base cost per order, plus the optional extra cost for every item after the first.
    const base = Number(method.settings?.cost ?? 0);
    const perItem = Number(method.settings?.perItemCost ?? 0);
    const extraItems = Math.max(0, Number(cart?.totalQuantity ?? 0) - 1);
    const raw = base + (Number.isFinite(perItem) && perItem > 0 ? perItem * extraItems : 0);
    const cost = Math.round(raw * 100) / 100;
    return {
      cost,
      label: method.name || 'Flat Rate Shipping'
    };
  }
};

export default FlatRateProvider;
