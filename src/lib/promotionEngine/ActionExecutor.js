import { allocateCents } from '../discountStacking.js';
import { computeBogo, normalizeBogoConfig } from '../bogo.js';

/**
 * Executes the actions of a promotion to calculate discount amounts.
 * Supports targeted discounts (products/categories), BXGY, quantity tiers, bundles, and fixed product prices.
 *
 * Besides the total, it says which cart lines the discount came off (`lineDiscounts`, aligned with cart.items, in
 * cents, adding up to discountAmount): src/lib/discountStacking.js needs it to decide, line by line, whether a coupon
 * may also apply. Each calculator adds its raw per-line amounts into `alloc`; the final split is proportional to them.
 */
/** The parts of a computeBogo result the cart needs (plain data, safe to send to the browser). */
function summarizeBogo(r) {
  return {
    freeUnits: r.freeUnits.length,
    freeByLine: r.freeByLine,
    sets: r.sets,
    giftsMissing: r.giftsMissing,
    limitReached: r.limitReached,
    nudge: r.nudge,
    buyUnits: r.buyUnits,
    getUnits: r.getUnits,
  };
}

export default class ActionExecutor {
  /**
   * @param {Object} promotion - The promotion model instance
   * @param {Object} cart - The cart object
   */
  static execute(promotion, cart) {
    console.log(`[Engine:Executor] Executing actions for: ${promotion.title}`);
    
    let discountAmount = 0;
    let isFreeShipping = false;
    const appliedActions = [];
    const items = cart.items || [];
    const lineRaw = items.map(() => 0);
    // BOGO actions' details (free units per line, gifts still to add, the next step), for the cart's notices.
    const bogo = [];

    if (!promotion.actions || !Array.isArray(promotion.actions)) {
      return { discountAmount, isFreeShipping, appliedActions, lineDiscounts: lineRaw, bogo };
    }

    const lineTotals = items.map(item => (Number(item.price) || 0) * (Number(item.quantity) || 0));

    for (const action of promotion.actions) {
      let currentActionDiscount = 0;
      const alloc = items.map(() => 0);

      // A target of 'product'/'category'/'collection' with no targetIds is a broken/
      // misconfigured promotion, not "no restriction" — it must NEVER silently fall back to
      // discounting the whole cart (that turned a "100% off one product" promo into "100%
      // off everything" when targetIds was empty). Only an explicit 'cart' target (or no
      // target at all) discounts the whole cart.
      const isTargeted = action.target === 'product' || action.target === 'category' || action.target === 'collection';

      switch (action.type) {
        case 'percentage_discount':
          if (isTargeted) {
            currentActionDiscount = action.targetIds?.length > 0
              ? this.calculateTargetedDiscount(cart, action, 'percentage', alloc)
              : 0;
          } else {
            currentActionDiscount = (cart.subtotal * (parseFloat(action.value) || 0)) / 100;
            lineTotals.forEach((t, i) => { alloc[i] += t; }); // cart-wide: every line, by value
          }
          break;

        case 'fixed_discount':
          if (isTargeted) {
            currentActionDiscount = action.targetIds?.length > 0
              ? this.calculateTargetedDiscount(cart, action, 'fixed', alloc)
              : 0;
          } else {
            currentActionDiscount = parseFloat(action.value) || 0;
            lineTotals.forEach((t, i) => { alloc[i] += t; }); // an order-level amount: spread by value
          }
          break;

        case 'free_shipping':
          isFreeShipping = true;
          break;

        case 'bxgy': {
          const info = {};
          currentActionDiscount = this.calculateBXGY(cart, action, alloc, info);
          if (info.result) bogo.push({ config: info.config, ...summarizeBogo(info.result) });
          break;
        }

        case 'fixed_product_price':
          currentActionDiscount = this.calculateFixedProductPrice(cart, action, alloc);
          break;

        case 'quantity_tier':
          currentActionDiscount = this.calculateQuantityTier(cart, action, alloc);
          break;

        case 'bundle':
          currentActionDiscount = this.calculateBundle(cart, action, alloc);
          break;

        default:
          console.warn(`[Engine:Executor] Action type ${action.type} not supported.`);
      }

      // Guardrail: a misconfigured or directly-DB-edited negative action value
      // must never turn a "discount" into a surcharge that increases the total.
      currentActionDiscount = Math.max(0, currentActionDiscount);

      appliedActions.push({
        ...action,
        calculatedValue: parseFloat(currentActionDiscount.toFixed(2))
      });
      discountAmount += currentActionDiscount;
      if (currentActionDiscount > 0) {
        // This action's amount, split over the lines it came from.
        const weights = alloc.some(w => w > 0) ? alloc : lineTotals;
        const sum = weights.reduce((s, w) => s + (w > 0 ? w : 0), 0);
        if (sum > 0) weights.forEach((w, i) => { if (w > 0) lineRaw[i] += (w / sum) * currentActionDiscount; });
      }
    }

    // Guardrail: Cannot discount more than the subtotal, and never negative.
    discountAmount = Math.max(0, Math.min(discountAmount, cart.subtotal));
    const finalAmount = parseFloat(discountAmount.toFixed(2));

    return {
      discountAmount: finalAmount,
      isFreeShipping,
      appliedActions,
      lineDiscounts: allocateCents(finalAmount, lineRaw),
      bogo
    };
  }

  /**
   * Calculates discount for specific products/categories/collections in the cart.
   */
  static calculateTargetedDiscount(cart, action, type, alloc = []) {
    let totalTargetedDiscount = 0;
    const targetIds = action.targetIds.map(id => id.toString());

    for (const [index, item] of (cart.items || []).entries()) {
      const productId = item.productId?.toString() || item.id?.toString();
      let matches = false;

      if (action.target === 'product' && targetIds.includes(productId)) {
        matches = true;
      } else if (action.target === 'category') {
        const itemCategories = item.categories?.map(c => c.toString()) || [];
        if (itemCategories.some(c => targetIds.includes(c))) {
          matches = true;
        }
      } else if (action.target === 'collection') {
        const itemCollections = item.collections?.map(c => c.toString()) || [];
        if (itemCollections.some(c => targetIds.includes(c))) {
          matches = true;
        }
      }

      if (matches) {
        const itemTotal = item.price * item.quantity;
        let lineDiscount = 0;
        if (type === 'percentage') {
          lineDiscount = (itemTotal * (parseFloat(action.value) || 0)) / 100;
        } else if (type === 'fixed') {
          lineDiscount = (parseFloat(action.value) || 0) * item.quantity;
        }
        totalTargetedDiscount += lineDiscount;
        if (lineDiscount > 0) alloc[index] = (alloc[index] || 0) + lineDiscount;
      }
    }
    return totalTargetedDiscount;
  }

  /**
   * Calculates Fixed Product Price discount.
   */
  static calculateFixedProductPrice(cart, action, alloc = []) {
    let totalDiscount = 0;
    if (action.target === 'product' && action.targetIds?.length > 0) {
      const targetIds = action.targetIds.map(id => id.toString());
      for (const [index, item] of (cart.items || []).entries()) {
        const productId = item.productId?.toString() || item.id?.toString();
        if (targetIds.includes(productId)) {
          if (item.price > action.value) {
            const lineDiscount = (item.price - action.value) * item.quantity;
            totalDiscount += lineDiscount;
            alloc[index] = (alloc[index] || 0) + lineDiscount;
          }
        }
      }
    }
    return totalDiscount;
  }

  /**
   * Calculates Quantity Tier / Break / Buy More Save More discount.
   */
  static calculateQuantityTier(cart, action, alloc = []) {
    const { quantityTiers = [], target, targetIds = [] } = action;
    if (quantityTiers.length === 0) return 0;

    // Filter qualifying items in the cart
    const qualifyingItems = [];
    const formattedTargetIds = targetIds.map(id => id.toString());

    for (const [index, item] of (cart.items || []).entries()) {
      const productId = item.productId?.toString() || item.id?.toString();
      let matches = false;
      if (target === 'cart' || !target) {
        matches = true;
      } else if (target === 'product' && formattedTargetIds.includes(productId)) {
        matches = true;
      } else if (target === 'category') {
        const itemCategories = item.categories?.map(c => c.toString()) || [];
        if (itemCategories.some(c => formattedTargetIds.includes(c))) {
          matches = true;
        }
      } else if (target === 'collection') {
        const itemCollections = item.collections?.map(c => c.toString()) || [];
        if (itemCollections.some(c => formattedTargetIds.includes(c))) {
          matches = true;
        }
      }

      if (matches) {
        qualifyingItems.push(item);
        // The tier discount is spread over the qualifying lines by value.
        alloc[index] = (alloc[index] || 0) + (item.price * item.quantity);
      }
    }

    const totalQty = qualifyingItems.reduce((sum, item) => sum + item.quantity, 0);
    if (totalQty === 0) return 0;

    // Find highest applicable tier
    const sortedTiers = [...quantityTiers].sort((a, b) => b.quantity - a.quantity);
    const applicableTier = sortedTiers.find(t => totalQty >= t.quantity);
    if (!applicableTier) return 0;

    const originalTotal = qualifyingItems.reduce((sum, item) => sum + (item.price * item.quantity), 0);

    if (applicableTier.priceType === 'per_unit') {
      const discountedTotal = totalQty * applicableTier.value;
      return Math.max(0, originalTotal - discountedTotal);
    } else if (applicableTier.priceType === 'total') {
      const expandedPrices = [];
      for (const item of qualifyingItems) {
        for (let i = 0; i < item.quantity; i++) {
          expandedPrices.push(item.price);
        }
      }
      expandedPrices.sort((a, b) => b - a);

      const itemsInTier = expandedPrices.slice(0, applicableTier.quantity);
      const originalPriceOfTierSet = itemsInTier.reduce((sum, p) => sum + p, 0);
      const discountForTierSet = Math.max(0, originalPriceOfTierSet - applicableTier.value);
      return discountForTierSet;
    } else if (applicableTier.priceType === 'percentage') {
      return (originalTotal * applicableTier.value) / 100;
    } else if (applicableTier.priceType === 'fixed_discount') {
      return Math.min(applicableTier.value, originalTotal);
    }

    return 0;
  }

  /**
   * Calculates Bundle discount.
   */
  static calculateBundle(cart, action, alloc = []) {
    const { bundleConfig } = action;
    if (!bundleConfig || !bundleConfig.products || bundleConfig.products.length === 0) return 0;

    let sets = Infinity;
    const requiredProductsMap = new Map();

    for (const reqProduct of bundleConfig.products) {
      const reqId = reqProduct.productId?.toString();
      requiredProductsMap.set(reqId, (requiredProductsMap.get(reqId) || 0) + (reqProduct.quantity || 1));
    }

    for (const [reqId, reqQty] of requiredProductsMap.entries()) {
      const cartItemsForProduct = cart.items?.filter(item => (item.productId?.toString() || item.id?.toString()) === reqId) || [];
      const totalCartQty = cartItemsForProduct.reduce((sum, item) => sum + item.quantity, 0);
      
      if (totalCartQty < reqQty) {
        return 0;
      }
      
      const productSets = Math.floor(totalCartQty / reqQty);
      if (productSets < sets) {
        sets = productSets;
      }
    }

    if (sets === 0 || sets === Infinity) return 0;

    let originalPriceOfBundleSet = 0;
    for (const [reqId, reqQty] of requiredProductsMap.entries()) {
      const cartItemsForProduct = cart.items?.filter(item => (item.productId?.toString() || item.id?.toString()) === reqId) || [];
      const price = cartItemsForProduct[0]?.price || 0;
      originalPriceOfBundleSet += price * reqQty;
    }

    const totalOriginalBundlesPrice = originalPriceOfBundleSet * sets;
    // The bundle discount is spread over the lines of the bundled products by value.
    (cart.items || []).forEach((item, index) => {
      const id = item.productId?.toString() || item.id?.toString();
      if (requiredProductsMap.has(id)) alloc[index] = (alloc[index] || 0) + (item.price * item.quantity);
    });

    if (bundleConfig.priceType === 'fixed_price') {
      const totalBundledPrice = bundleConfig.value * sets;
      return Math.max(0, totalOriginalBundlesPrice - totalBundledPrice);
    } else if (bundleConfig.priceType === 'discount_percentage') {
      return (totalOriginalBundlesPrice * bundleConfig.value) / 100;
    } else if (bundleConfig.priceType === 'discount_fixed') {
      return Math.min(bundleConfig.value * sets, totalOriginalBundlesPrice);
    }

    return 0;
  }

  /**
   * Calculates Buy X Get Y (BXGY) discount: the rules live in src/lib/bogo.js (computeBogo), shared with the admin
   * preview and the storefront texts. `info` (optional) receives the result, for the cart's nudges and gift prompt.
   */
  static calculateBXGY(cart, action, alloc = [], info = null) {
    const config = normalizeBogoConfig(action.bxgyConfig || {});
    const result = computeBogo(cart.items || [], config);
    result.lineDiscounts.forEach((d, i) => { if (d > 0) alloc[i] = (alloc[i] || 0) + d; });
    if (info) {
      info.config = config;
      info.result = result;
    }
    return result.discount;
  }
}
