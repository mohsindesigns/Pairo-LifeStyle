// Storefront price display: ONE place that decides what price a shopper is shown for a product or a cart line.
//
// Pure and client-safe (no DB, no Node APIs). Its input is the "store pricing" snapshot built on the server by
// src/lib/storefrontPricing.js (the live automatic coupon and automatic promotions, as public data) and handed to the
// client through the site context. Its math mirrors what checkout charges:
//   - automatic coupon (Discount.autoApply): src/lib/autoDiscount.js evaluateAutoDiscount +
//     src/lib/couponValidator.js calculateEligibleSubtotal / applyDiscountCap, rounded to cents the same way;
//   - automatic promotions (Promotion.isAutomatic): src/lib/promotionEngine/ActionExecutor.js.
// A reduced price is only shown when checkout is certain to charge it for that item. Anything that depends on the rest
// of the cart or on who the shopper is (minimum spend, first order, signed in, newsletter, chosen customers, a cap that
// one unit already reaches, an order-level fixed amount, BOGO/tier/bundle rules) is shown as a note instead.

/** Cents rounding, the same as the server's Math.round(x * 100) / 100. */
export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export const MINUS = "−";

const money = (n) => {
  const v = round2(n);
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })}`;
};

const idStr = (x) => {
  if (x === null || x === undefined) return "";
  if (typeof x === "object") {
    if (typeof x.toHexString === "function") return x.toHexString(); // a BSON ObjectId (its _id is itself)
    if (x._id !== undefined && x._id !== x) return idStr(x._id);
    return "";
  }
  return String(x);
};

/** The ids a product / cart line can be matched on: its own ids, its categories and collections (objects or ids). */
export function productRefs(p = {}) {
  const productIds = [p._id, p.productId, p.id].map(idStr).filter(Boolean);
  const categoryIds = (Array.isArray(p.categories) ? p.categories : []).map(idStr).filter(Boolean);
  const collectionIds = (Array.isArray(p.collections) ? p.collections : []).map(idStr).filter(Boolean);
  return { productIds, categoryIds, collectionIds };
}

const toTime = (d) => (d ? new Date(d).getTime() : NaN);

/** Inside its start/end dates at `now` (a missing date means open-ended). */
export function isWithinDates(x, now = Date.now()) {
  if (!x) return false;
  const t = typeof now === "number" ? now : new Date(now).getTime();
  const start = toTime(x.startDate);
  const end = toTime(x.endDate);
  if (Number.isFinite(start) && t < start) return false;
  if (Number.isFinite(end) && t > end) return false;
  return true;
}

// ---------------------------------------------------------------- automatic coupon (Discount.autoApply)

/**
 * Whether one item counts toward the automatic coupon's eligible subtotal: calculateEligibleSubtotal's rules
 * (specific products, specific categories, excludeSaleItems with price < compareAtPrice).
 */
export function isItemEligibleForAutoDiscount(ad, item) {
  if (!ad) return false;
  const refs = productRefs(item);
  if (ad.productIds?.length && !refs.productIds.some((id) => ad.productIds.includes(id))) return false;
  if (ad.categoryIds?.length && !refs.categoryIds.some((id) => ad.categoryIds.includes(id))) return false;
  if (ad.excludeSaleItems) {
    const price = Number(item.price) || 0;
    const compare = item.compareAtPrice === null || item.compareAtPrice === undefined || item.compareAtPrice === "" ? null : Number(item.compareAtPrice);
    if (compare !== null && compare > price) return false;
  }
  return true;
}

/** applyDiscountCap from couponValidator, for the public coupon shape. */
export function applyCap(ad, amount) {
  if (ad?.maxDiscountAmount !== null && ad?.maxDiscountAmount !== undefined && ad.maxDiscountAmount >= 0) {
    return Math.min(amount, ad.maxDiscountAmount);
  }
  return amount;
}

/**
 * The automatic coupon's amount for a cart, computed exactly like evaluateAutoDiscount (eligible subtotal, percentage
 * or fixed, never more than the eligible subtotal, cap, cents). Only the cart-content conditions are checked here
 * (minimum spend on the whole subtotal, minimum quantity); the shopper conditions are the server's to check.
 * @param lines [{ price, compareAtPrice, quantity, _id|id, categories }]
 */
export function computeAutoDiscountForCart(ad, lines = []) {
  if (!ad) return { applied: false, amount: 0, eligibleSubtotal: 0 };
  const subtotal = lines.reduce((s, l) => s + (Number(l.price) || 0) * (l.quantity || 0), 0);
  const quantity = lines.reduce((s, l) => s + (l.quantity || 0), 0);
  if (subtotal < (ad.minPurchase || 0)) return { applied: false, amount: 0, eligibleSubtotal: 0, reason: "minPurchase" };
  if ((ad.minQuantity || 0) > 0 && quantity < ad.minQuantity) return { applied: false, amount: 0, eligibleSubtotal: 0, reason: "minQuantity" };
  const eligibleSubtotal = lines.reduce((s, l) => (isItemEligibleForAutoDiscount(ad, l) ? s + (Number(l.price) || 0) * (l.quantity || 0) : s), 0);
  const raw = ad.type === "percentage" ? (eligibleSubtotal * ad.value) / 100 : ad.value;
  const amount = round2(applyCap(ad, Math.min(raw, eligibleSubtotal)));
  return { applied: amount > 0, amount, eligibleSubtotal };
}

/** "30% off" / "$20 off". */
export function offText(type, value) {
  return type === "percentage" ? `${Number(value)}% off` : `${money(value)} off`;
}

/** The conditions of the automatic coupon a single product page cannot know are met. */
export function autoDiscountConditions(ad) {
  if (!ad) return [];
  const c = [];
  if ((ad.minPurchase || 0) > 0) c.push("minPurchase");
  if ((ad.minQuantity || 0) > 0) c.push("minQuantity");
  if (ad.firstOrderOnly) c.push("firstOrder");
  if (ad.userRegistrationRequired) c.push("signedIn");
  if (ad.newsletterSubscribedOnly) c.push("newsletter");
  if (ad.customersOnly) c.push("customers");
  if (ad.mayBeReplaced) c.push("otherOffer");
  return c;
}

/**
 * Shopper-facing sentence for an offer that is not (or not always) taken off this product's price, e.g.
 * "Extra 30% off orders over $200", "30% off your first order", "$20 off your order", "Extra 30% off, up to $50".
 */
export function describeConditionalOffer(ad, { extra = false } = {}) {
  const conds = autoDiscountConditions(ad);
  const off = offText(ad.type, ad.value);
  let text = `${extra && ad.type === "percentage" ? "Extra " : ""}${off}`;
  const minSpend = conds.includes("minPurchase") ? ` over ${money(ad.minPurchase)}` : "";
  const minQty = conds.includes("minQuantity") ? ` of ${ad.minQuantity}+ items` : "";
  if (conds.includes("firstOrder")) text += ` your first order${minSpend}${minQty}`;
  else if (minSpend || minQty) text += ` orders${minSpend}${minQty}`;
  else if (ad.type !== "percentage") text += " your order";
  if (ad.type === "percentage" && ad.maxDiscountAmount !== null && ad.maxDiscountAmount !== undefined && ad.maxDiscountAmount >= 0) {
    text += `, up to ${money(ad.maxDiscountAmount)} off`;
  }
  const who = [];
  if (conds.includes("signedIn")) who.push("when signed in");
  if (conds.includes("newsletter")) who.push("for newsletter subscribers");
  if (conds.includes("customers")) who.push("for selected customers");
  if (who.length) text += ` ${who.join(", ")}`;
  if (conds.includes("otherOffer")) text += " (unless another offer applies)";
  return text;
}

/** Small print that stays true even when the price is shown reduced (limits per customer / device). */
function limitFineprint(limit, perDevice) {
  const out = [];
  if (limit) out.push(`Limit ${limit} order${limit === 1 ? "" : "s"} per customer`);
  if (perDevice) out.push("One per device");
  return out;
}

// ---------------------------------------------------------------- automatic promotions (Promotion.isAutomatic)

function touches(t, refs) {
  if (!t) return false;
  if (t.type === "all") return true;
  const ids = t.ids || [];
  if (t.type === "product") return refs.productIds.some((id) => ids.includes(id));
  if (t.type === "category") return refs.categoryIds.some((id) => ids.includes(id));
  if (t.type === "collection") return refs.collectionIds.some((id) => ids.includes(id));
  return false;
}

/** Whether an automatic promotion concerns this product (its discount target, or its BOGO / tier / bundle pools). */
export function promotionTouchesProduct(promo, item) {
  const refs = productRefs(item);
  return (promo.targets || []).some((t) => touches(t, refs));
}

/** One unit's discount from a simple automatic promotion, as ActionExecutor computes it. */
export function promotionUnitDiscount(promo, price) {
  const a = promo.action || {};
  const value = parseFloat(a.value) || 0;
  let d = 0;
  if (a.type === "percentage_discount") d = (price * value) / 100;
  else if (a.type === "fixed_discount") d = value;
  else if (a.type === "fixed_product_price") d = price > value ? price - value : 0;
  return Math.max(0, Math.min(d, price));
}

// ---------------------------------------------------------------- the one product price

/**
 * What to show for one product (or one selected variant) before it is in the cart.
 *
 * @param item     { price, compareAtPrice, _id|id, categories, collections } (variant price/compareAtPrice already picked)
 * @param pricing  the store pricing snapshot ({ autoDiscount, promotions }) or null
 * @param options  { now }
 * @returns {{
 *   regular: number|null,   // regular price (compareAtPrice) when the item is marked down, else null
 *   sale: number,           // the item's own price
 *   final: number,          // what checkout charges for one unit when bought (guaranteed), never a conditional price
 *   onSale: boolean, promoApplied: boolean,
 *   discountLabel: string|null,   // "New Year sale −30%"
 *   promoPercent: number|null,    // the automatic promotion's own percentage, when it is one
 *   percentOff: number,           // total saving vs the highest struck price, in %
 *   discounts: Array<{ label, amount, percent }>,
 *   notes: string[],              // conditional offers: "Extra 30% off orders over $200"
 *   badges: string[],             // rule badges that never change the price: "Buy 2, get 1 free"
 *   fineprint: string[],          // still-true limits on a shown price: "Limit 1 order per customer"
 *   universal: boolean,           // the final price holds for every shopper (no per-customer/device limit)
 * }}
 */
export function getDisplayPricing(item, pricing, { now = Date.now() } = {}) {
  const price = round2(item?.price);
  const rawCompare = item?.compareAtPrice ?? item?.oldPrice;
  const compare = rawCompare === null || rawCompare === undefined || rawCompare === "" ? null : Number(rawCompare);
  const onSale = compare !== null && Number.isFinite(compare) && compare > price;

  const out = {
    regular: onSale ? round2(compare) : null,
    sale: price,
    final: price,
    onSale,
    promoApplied: false,
    discountLabel: null,
    promoPercent: null,
    percentOff: onSale ? Math.round(((compare - price) / compare) * 100) : 0,
    discounts: [],
    notes: [],
    badges: [],
    fineprint: [],
    universal: true,
  };
  if (!pricing || !item) return out;

  let final = price;

  // Automatic promotions. Checkout runs these first; the automatic coupon is only used when none applies
  // (the server snapshot already drops or marks the coupon accordingly).
  for (const promo of pricing.promotions || []) {
    if (!isWithinDates(promo, now)) continue;
    if (!promotionTouchesProduct(promo, item)) continue;
    if (promo.kind === "price" && promo.guaranteed) {
      const d = round2(promotionUnitDiscount(promo, price));
      if (d > 0) {
        final -= d;
        const percent = promo.action?.type === "percentage_discount" ? Number(promo.action.value) : null;
        out.discounts.push({ label: promo.title, amount: d, percent });
        out.fineprint.push(...limitFineprint(promo.perCustomerLimit, false));
        if (promo.perCustomerLimit) out.universal = false;
      }
    } else if (promo.kind === "price") {
      out.notes.push(`${promo.title}: ${promo.badge} on qualifying orders`);
    } else if (promo.badge) {
      if (promo.kind === "badge") out.badges.push(promo.badge);
      else out.notes.push(promo.badge);
    }
  }

  // The automatic coupon.
  const ad = pricing.autoDiscount;
  if (ad && isWithinDates(ad, now) && isItemEligibleForAutoDiscount(ad, { ...item, price, compareAtPrice: compare })) {
    const conditional = autoDiscountConditions(ad).length > 0;
    if (ad.type !== "percentage") {
      // An order-level fixed amount is never spread over products.
      out.notes.push(`${ad.label}: ${describeConditionalOffer(ad)}`);
    } else {
      const unit = (price * ad.value) / 100;
      const capHit = ad.maxDiscountAmount !== null && ad.maxDiscountAmount !== undefined && ad.maxDiscountAmount >= 0 && unit > ad.maxDiscountAmount;
      if (conditional || capHit) {
        out.notes.push(`${ad.label}: ${describeConditionalOffer(ad, { extra: onSale })}`);
      } else {
        // Same per-unit math as checkout for a one-unit cart: computeAuthoritativeCheckout subtracts the unrounded
        // amount and the charge is rounded to cents once (create-payment-intent), so round the final price, not the
        // discount (they only differ for sub-cent amounts).
        const d = applyCap(ad, Math.min(unit, price));
        if (d > 0) {
          final -= d;
          out.discounts.push({ label: ad.label, amount: round2(d), percent: Number(ad.value) });
          if (ad.maxDiscountAmount !== null && ad.maxDiscountAmount !== undefined && ad.maxDiscountAmount >= 0) {
            out.fineprint.push(`Up to ${money(ad.maxDiscountAmount)} off per order`);
          }
          out.fineprint.push(...limitFineprint(ad.perCustomerLimit, ad.perDevice));
          if (ad.perCustomerLimit || ad.perDevice) out.universal = false;
        }
      }
    }
  }

  out.final = round2(Math.max(0, final));
  if (out.discounts.length) {
    out.promoApplied = out.final < price;
    out.discountLabel = out.discounts.map((d) => (d.percent ? `${d.label} ${MINUS}${d.percent}%` : `${d.label} ${MINUS}${money(d.amount)}`)).join(" + ");
    const single = out.discounts.length === 1 ? out.discounts[0].percent : null;
    out.promoPercent = single ?? null;
    const ref = out.regular ?? price;
    out.percentOff = ref > 0 ? Math.round(((ref - out.final) / ref) * 100) : 0;
  }
  return out;
}

/** The price search engines / product feeds may state: the final price only when it holds for everyone. */
export function guaranteedPrice(item, pricing, opts) {
  const p = getDisplayPricing(item, pricing, opts);
  return p.promoApplied && p.universal ? p.final : p.sale;
}

// ---------------------------------------------------------------- cart lines

/**
 * Splits a server-computed discount amount over lines in proportion to their weights, in whole cents, so the parts
 * add up to exactly the amount (largest remainder). Returns an array of amounts aligned with `weights`.
 */
export function allocateCents(amount, weights) {
  const totalCents = Math.round((Number(amount) || 0) * 100);
  const sum = weights.reduce((s, w) => s + (w > 0 ? w : 0), 0);
  if (!(sum > 0) || totalCents <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => ((w > 0 ? w : 0) / sum) * totalCents);
  const base = exact.map(Math.floor);
  let left = totalCents - base.reduce((s, c) => s + c, 0);
  const order = exact.map((e, i) => [e - Math.floor(e), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0 && k < order.length; k++) {
    const i = order[k][1];
    if (weights[i] > 0) { base[i] += 1; left -= 1; }
  }
  return base.map((c) => c / 100);
}

/** Display name of an applied discount: "New Year sale (−30%)". */
export function appliedDiscountLabel(p) {
  if (!p) return "Discount";
  const title = p.title || (p.code ? `Discount (${p.code})` : "Discount");
  const isPct = p.type === "percentage" || p.type === "percentage_discount";
  if (isPct && Number(p.value) > 0 && !/%/.test(title)) return `${title} (${MINUS}${Number(p.value)}%)`;
  return title;
}

/**
 * The Discount rows of the totals: one per applied promotion, adding up to exactly `discountTotal` (the server's
 * number, which is what checkout charges).
 */
export function discountRows(appliedPromo, discountTotal) {
  const total = round2(discountTotal);
  if (!(total > 0)) return [];
  const list = (appliedPromo?.appliedPromotions || []).filter((p) => Number(p.discountAmount) > 0);
  if (list.length <= 1) {
    const p = list[0] || appliedPromo?.appliedPromotions?.[0] || null;
    return [{ key: String(p?.promotionId || p?.code || "discount"), label: p ? appliedDiscountLabel(p) : (appliedPromo?.code ? `Discount (${appliedPromo.code})` : "Discount"), amount: total, isSitewide: !!p?.isSitewide }];
  }
  const rows = list.map((p, i) => ({ key: String(p.promotionId || p.code || i), label: appliedDiscountLabel(p), amount: round2(p.discountAmount), isSitewide: !!p.isSitewide }));
  const diff = round2(total - rows.reduce((s, r) => s + r.amount, 0));
  if (diff !== 0) rows[rows.length - 1].amount = round2(rows[rows.length - 1].amount + diff);
  return rows;
}

function linePromoWeights(p, lines, pricing) {
  // The automatic coupon: its own eligibility rules (product/category restriction, sale items).
  if (p.isSitewide) {
    const ad = pricing?.autoDiscount;
    if (!ad || (p.code && ad.code && ad.code !== p.code)) return null;
    return lines.map((l) => (isItemEligibleForAutoDiscount(ad, l) ? (Number(l.price) || 0) * l.quantity : 0));
  }
  // An engine promotion with a single plain percentage action (cart-wide or targeted).
  const actions = p.rulesSnapshot?.actions || [];
  if (actions.length !== 1) return null;
  const a = actions[0];
  if (a.type !== "percentage_discount") return null;
  const target = a.target || "cart";
  if (target === "cart") return lines.map((l) => (Number(l.price) || 0) * l.quantity);
  const ids = (a.targetIds || []).map(String);
  if (!ids.length) return null;
  return lines.map((l) => (touches({ type: target, ids }, productRefs(l)) ? (Number(l.price) || 0) * l.quantity : 0));
}

/**
 * Per-line share of each applied discount, for the small "With New Year sale: $175" note under a cart line.
 * Shares are split from the server's amounts, so they always add up to the Discount rows. Discounts whose split
 * isn't knowable line by line (typed codes, BOGO/tier/bundle, fixed amounts) get no per-line note.
 * @returns Array (aligned with lines) of { total, discount, final, labels }
 */
export function cartLineBreakdown(lines = [], appliedPromo, pricing) {
  const result = lines.map((l) => ({ total: round2((Number(l.price) || 0) * l.quantity), discount: 0, final: null, labels: [] }));
  for (const p of appliedPromo?.appliedPromotions || []) {
    const amount = Number(p.discountAmount) || 0;
    if (!(amount > 0)) continue;
    if (p.isSitewide ? p.type !== "percentage" : p.type !== "percentage_discount") continue;
    if (!p.isSitewide && p.isLegacy) continue;
    const weights = linePromoWeights(p, lines, pricing);
    if (!weights || !weights.some((w) => w > 0)) continue;
    const parts = allocateCents(amount, weights);
    parts.forEach((c, i) => {
      if (c > 0) {
        result[i].discount = round2(result[i].discount + c);
        result[i].labels.push(p.title || "Discount");
      }
    });
  }
  for (const r of result) if (r.discount > 0) r.final = round2(r.total - r.discount);
  return result;
}

// ---------------------------------------------------------------- sale colour (Discount.saleColor)

/** Strong accessible red: 5.9:1 on white. */
export const DEFAULT_SALE_COLOR = "#C8102E";
export const SALE_COLOR_RE = /^#[0-9a-f]{6}$/i;
const WHITE = "#ffffff";
const INK = "#111111";

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const toHex = (rgb) => `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;

/** WCAG relative luminance of a #rrggbb colour. */
export function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two #rrggbb colours (1 to 21). */
export function contrastRatio(a, b) {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** The colour darkened (mixed towards black) just enough to reach `min` contrast on white. */
export function darkenForContrast(hex, min = 4.5) {
  const rgb = hexToRgb(hex);
  for (let k = 0; k <= 100; k += 2) {
    const c = toHex(rgb.map((v) => v * (1 - k / 100)));
    if (contrastRatio(c, WHITE) >= min) return c;
  }
  return "#000000";
}

/**
 * How the sale colour is used on the white storefront, keeping text contrast at 4.5:1 or more:
 *   text      the discounted price and sale notes: the colour itself, or a darkened shade of it when too light;
 *   pillBg/pillText  the sale badge, a filled pill of the colour itself with white text when that reads; on a colour
 *             too light for white text the pill keeps the colour with dark text, and if neither reads, the pill uses
 *             the darkened shade with white text.
 */
export function saleTone(color) {
  const base = SALE_COLOR_RE.test(String(color || "")) ? String(color).toLowerCase() : DEFAULT_SALE_COLOR.toLowerCase();
  const passes = contrastRatio(base, WHITE) >= 4.5;
  const text = passes ? base : darkenForContrast(base);
  let pillBg = base;
  let pillText = WHITE;
  if (!passes) {
    if (contrastRatio(base, INK) >= 4.5) pillText = INK;
    else pillBg = text;
  }
  return { color: base, text, pillBg, pillText, adjusted: !passes };
}
