// Buy X Get Y ("BOGO") rules: the ONE place that decides which units of a cart are free, plus the plain-English texts
// the admin summary, the storefront badge and the cart nudges show. Pure and client-safe (no DB, no Node APIs):
// src/lib/promotionEngine/ActionExecutor.js prices with it (so the cart check, checkout and the order all go through
// it), the admin action block previews with it, and src/lib/storefrontPricing.js / src/lib/bogoOffers.js word it.
//
// The rules (Promotion.actions[].bxgyConfig, read through normalizeBogoConfig):
//   - Buy requirement: buyQty units from the buy pool (products / categories / collections / any product).
//   - What is free (getMode):
//       "gift"  a specific gift product (getTargetIds = the gift products). Its units in the cart are the "get" units;
//               the storefront offers to add it when the buy requirement is met and it isn't in the cart yet.
//       "any"   any unit from the get pool (getType / getTargetIds; may be the same pool as the buy one).
//   - A unit counts either as bought or as free, never both: with buy 2 / get 1 from the same pool, 2 units give
//     nothing, 3 give 1 free, 5 give 1 free, 6 give 2 free (when repeating).
//   - Sets: the number of complete offers in the cart is the largest k with
//         k*buyQty <= units that can be bought, k*getQty <= units that can be free, k*(buyQty+getQty) <= all of them,
//     where a unit in both pools can serve either way. Not repeating: at most 1 set. "Max free items per order" caps
//     the free units. Free units = k*getQty (capped).
//   - Which units are free: every unit that can be free is sorted by price (cheapest first by default, or most
//     expensive first), and the free ones are taken from that end; a unit that is also needed to meet the buy
//     requirement is skipped (the rest count as bought). Ties: units only in the get pool first, then cart order.
//   - Must be the same product: each product (any size / variant) is counted on its own: every buyQty+getQty units of
//     one product give getQty of them free (the cheapest / most expensive of that product's units). Not repeating:
//     one set in the whole order. Not used with a gift product.
//   - Each free unit's discount: free = its price; percentage = that % of its price; fixed = that amount (never more
//     than the price). "Free item worth up to $X" then caps each free unit's discount at $X.
// Legacy promotions (saved before getMode / repeat / maxFreeValue / maxFreeItems existed) read as "any item from"
// their get pool, repeating, no cap, no max: the same meaning they always had, except that a unit no longer counts as
// both bought and free.

import { formatPrice } from "./money.js";

export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const ids = (list) => (Array.isArray(list) ? list.map((x) => String(x?._id ?? x)).filter(Boolean) : []);
const posNum = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const posInt = (v, fallback) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n >= 1 ? n : fallback;
};

/** bxgyConfig, with legacy fields and defaults resolved. */
export function normalizeBogoConfig(c = {}) {
  c = c || {};
  const mode = c.getMode === "gift" ? "gift" : "any";
  const buyType = ["product", "category", "collection", "all"].includes(c.buyType) ? c.buyType : "product";
  const buyIds = ids(c.buyTargetIds).length ? ids(c.buyTargetIds) : (c.buyX ? [String(c.buyX)] : []);
  const getType = mode === "gift" ? "product" : (["product", "category", "collection", "all"].includes(c.getType) ? c.getType : "product");
  const getIds = ids(c.getTargetIds).length ? ids(c.getTargetIds) : (c.getY ? [String(c.getY)] : []);
  const discountType = ["free", "percentage", "fixed"].includes(c.discountType) ? c.discountType : "free";
  let discountValue = Number(c.discountValue);
  if (!Number.isFinite(discountValue)) discountValue = discountType === "percentage" ? 100 : 0;
  return {
    mode,
    buyType,
    buyIds,
    buyQty: posInt(c.buyQty, 1),
    getType,
    getIds,
    getQty: posInt(c.getQty, 1),
    discountType,
    discountValue: Math.max(0, discountType === "percentage" ? Math.min(100, discountValue) : discountValue),
    sameProduct: mode === "any" && !!c.mustBeSameProduct,
    pick: c.useCheapest === false ? "most_expensive" : "cheapest",
    maxFreeValue: posNum(c.maxFreeValue),
    repeat: c.repeat !== false,
    maxFreeItems: posNum(c.maxFreeItems) ? Math.floor(posNum(c.maxFreeItems)) : null,
  };
}

/** Whether the rule can work at all (its pools are set). */
export function isBogoConfigured(cfg) {
  return (cfg.buyType === "all" || cfg.buyIds.length > 0) && (cfg.getType === "all" || cfg.getIds.length > 0);
}

const lineProductId = (l) => String(l.productId ?? l.id ?? l._id ?? "");
const lineList = (l, key) => (Array.isArray(l[key]) ? l[key].map((x) => String(x?._id ?? x)) : []);

/** Whether a cart line is in a pool ({ type, ids }). */
export function lineInPool(line, type, poolIds) {
  if (type === "all") return true;
  if (type === "product") return poolIds.includes(lineProductId(line));
  if (type === "category") return lineList(line, "categories").some((c) => poolIds.includes(c));
  if (type === "collection") return lineList(line, "collections").some((c) => poolIds.includes(c));
  return false;
}

/** The discount on one free unit of this price (discount type, then the "worth up to" cap). */
export function freeUnitDiscount(cfg, price) {
  const p = Math.max(0, Number(price) || 0);
  let d = p;
  if (cfg.discountType === "percentage") d = (p * cfg.discountValue) / 100;
  else if (cfg.discountType === "fixed") d = Math.min(cfg.discountValue, p);
  if (cfg.maxFreeValue !== null) d = Math.min(d, cfg.maxFreeValue);
  return Math.max(0, d);
}

/** Largest number of complete sets: b0 buy-only units, g0 get-only units, c units in both pools. */
export function maxSets(b0, g0, c, buyQty, getQty) {
  return Math.max(0, Math.min(
    Math.floor((b0 + c) / buyQty),
    Math.floor((g0 + c) / getQty),
    Math.floor((b0 + g0 + c) / (buyQty + getQty)),
  ));
}

/** Free units for k sets, after "once per order" and "max free items". */
function freeCountFor(cfg, k) {
  let sets = cfg.repeat ? k : Math.min(k, 1);
  let free = sets * cfg.getQty;
  if (cfg.maxFreeItems !== null) free = Math.min(free, cfg.maxFreeItems);
  return free;
}

/** Whether no more free units can ever be earned in this order (once per order used, or max free items reached). */
function limitReached(cfg, free) {
  if (cfg.maxFreeItems !== null && free >= cfg.maxFreeItems) return true;
  if (!cfg.repeat && free >= cfg.getQty) return true;
  return false;
}

const preferOrder = (cfg) => (a, b) => {
  const byPrice = cfg.pick === "cheapest" ? a.price - b.price : b.price - a.price;
  if (byPrice !== 0) return byPrice;
  if (a.buy !== b.buy) return a.buy ? 1 : -1; // keep units that can also be bought for the buy requirement
  return a.lineIndex - b.lineIndex || a.n - b.n;
};

/** Whether added buy units would also be in the get pool (so they can serve either way). */
function poolsOverlap(cfg) {
  if (cfg.buyType === "all" || cfg.getType === "all") return true;
  return cfg.buyType === cfg.getType && cfg.buyIds.some((id) => cfg.getIds.includes(id));
}

/**
 * Applies a BOGO rule to a cart.
 * @param lines [{ price, quantity, productId|id, categories, collections }]
 * @param config bxgyConfig (raw) or a normalized config
 * @returns {{
 *   discount: number,                 // total, not rounded
 *   lineDiscounts: number[],          // per line, aligned with lines
 *   freeUnits: Array<{ lineIndex, price, discount }>,
 *   freeByLine: Object<number, number>, // line index -> free units on it
 *   sets: number,                     // complete offers in the cart
 *   buyUnits: number, getUnits: number, // units in the buy / get pool
 *   giftsMissing: number,             // gift mode: gift units earned but not in the cart
 *   limitReached: boolean,
 *   nudge: null | { kind: "buy"|"get"|"both"|"same", need: number, alsoGet?: number, productId?: string, another: boolean },
 * }}
 */
export function computeBogo(lines = [], config = {}) {
  const cfg = config && config.mode ? config : normalizeBogoConfig(config);
  const lineDiscounts = lines.map(() => 0);
  const empty = { discount: 0, lineDiscounts, freeUnits: [], freeByLine: {}, sets: 0, buyUnits: 0, getUnits: 0, giftsMissing: 0, limitReached: false, nudge: null };
  if (!isBogoConfigured(cfg)) return empty;

  // One entry per unit.
  const units = [];
  lines.forEach((l, lineIndex) => {
    const qty = Math.max(0, Math.floor(Number(l.quantity) || 0));
    if (!qty) return;
    const buy = lineInPool(l, cfg.buyType, cfg.buyIds);
    const get = lineInPool(l, cfg.getType, cfg.getIds);
    if (!buy && !get) return;
    for (let n = 0; n < qty; n++) units.push({ lineIndex, n, price: Math.max(0, Number(l.price) || 0), productId: lineProductId(l), buy, get });
  });
  const buyUnits = units.filter((u) => u.buy).length;
  const getUnits = units.filter((u) => u.get).length;

  const take = (chosen) => {
    let discount = 0;
    const freeUnits = [];
    const freeByLine = {};
    for (const u of chosen) {
      const d = freeUnitDiscount(cfg, u.price);
      discount += d;
      lineDiscounts[u.lineIndex] += d;
      freeByLine[u.lineIndex] = (freeByLine[u.lineIndex] || 0) + 1;
      freeUnits.push({ lineIndex: u.lineIndex, price: u.price, discount: d });
    }
    return { discount, freeUnits, freeByLine };
  };

  // ---- Same product: each product counted on its own.
  if (cfg.sameProduct) {
    const step = cfg.buyQty + cfg.getQty;
    const byProduct = new Map();
    for (const u of units) {
      if (!(u.buy && u.get)) continue;
      if (!byProduct.has(u.productId)) byProduct.set(u.productId, []);
      byProduct.get(u.productId).push(u);
    }
    const sets = [];
    for (const list of byProduct.values()) {
      const k = Math.floor(list.length / step);
      if (!k) continue;
      const free = [...list].sort(preferOrder(cfg)).slice(0, k * cfg.getQty);
      for (let s = 0; s < k; s++) sets.push(free.slice(s * cfg.getQty, (s + 1) * cfg.getQty));
    }
    const setValue = (s) => s.reduce((t, u) => t + u.price, 0);
    sets.sort((a, b) => (cfg.pick === "cheapest" ? setValue(a) - setValue(b) : setValue(b) - setValue(a)));
    const usedSets = cfg.repeat ? sets : sets.slice(0, 1);
    let chosen = usedSets.flat();
    if (cfg.maxFreeItems !== null) chosen = chosen.slice(0, cfg.maxFreeItems);
    const res = take(chosen);
    const reached = limitReached(cfg, chosen.length);
    let nudge = null;
    if (!reached) {
      for (const [productId, list] of byProduct.entries()) {
        const need = step - (list.length % step);
        if (!nudge || need < nudge.need) nudge = { kind: "same", need, productId, another: chosen.length > 0 };
      }
    }
    return { ...empty, ...res, lineDiscounts, sets: usedSets.length, buyUnits, getUnits, limitReached: reached, nudge };
  }

  // ---- Pools (any item from / gift product).
  const b0 = units.filter((u) => u.buy && !u.get).length;
  const g0 = units.filter((u) => u.get && !u.buy).length;
  const c = units.filter((u) => u.buy && u.get).length;
  const k = maxSets(b0, g0, c, cfg.buyQty, cfg.getQty);
  const freeCount = freeCountFor(cfg, k);
  const setsUsed = Math.ceil(freeCount / cfg.getQty);
  const buyNeeded = setsUsed * cfg.buyQty;

  const chosen = [];
  let buyCapacity = b0 + c;
  for (const u of units.filter((x) => x.get).sort(preferOrder(cfg))) {
    if (chosen.length >= freeCount) break;
    if (u.buy) {
      if (buyCapacity - 1 < buyNeeded) continue;
      buyCapacity -= 1;
    }
    chosen.push(u);
  }
  const res = take(chosen);
  const reached = limitReached(cfg, chosen.length);

  // Gift units the shopper could still add for free (as if gift units were unlimited).
  const BIG = 100000;
  const potentialFree = (bAdd) => freeCountFor(cfg, maxSets(b0 + bAdd, g0 + BIG, c, cfg.buyQty, cfg.getQty));
  const giftsMissing = cfg.mode === "gift" ? Math.max(0, potentialFree(0) - chosen.length) : 0;

  // What one more step would take.
  let nudge = null;
  const relevant = units.length > 0;
  if (relevant && !reached) {
    const another = chosen.length > 0;
    const maxStep = cfg.buyQty + cfg.getQty;
    if (cfg.mode === "gift") {
      if (giftsMissing === 0) {
        const now = potentialFree(0);
        for (let m = 1; m <= maxStep; m++) {
          if (potentialFree(m) > now) { nudge = { kind: "buy", need: m, another }; break; }
        }
      }
    } else if (poolsOverlap(cfg) || c > 0) {
      for (let m = 1; m <= maxStep; m++) {
        if (freeCountFor(cfg, maxSets(b0, g0, c + m, cfg.buyQty, cfg.getQty)) > chosen.length) { nudge = { kind: "both", need: m, another }; break; }
      }
    } else {
      const next = k + 1;
      const buyNeed = Math.max(0, next * cfg.buyQty - b0);
      const getNeed = Math.max(0, next * cfg.getQty - g0);
      if (buyNeed > 0) nudge = { kind: "buy", need: buyNeed, alsoGet: getNeed, another };
      else if (getNeed > 0) nudge = { kind: "get", need: getNeed, another };
    }
  }

  return { ...empty, ...res, lineDiscounts, sets: setsUsed, buyUnits, getUnits, giftsMissing, limitReached: reached, nudge };
}

// ---------------------------------------------------------------- words

// "$20" / "$24.50" (USD, unchanged) or "Rs 5,600". The word functions below take the store currency as their last
// argument (USD when left out).
const money = (n, currency = "USD") => formatPrice(round2(n), currency);

const INVARIANT = new Set(["jeans", "pants", "shorts", "trousers", "leggings", "clothes", "accessories", "goods"]);
/** "Jackets" -> "jacket" (one), "jackets" (several). Category / collection names only. */
export function countNoun(name, n) {
  const lower = String(name || "").trim().toLowerCase();
  if (!lower) return n === 1 ? "item" : "items";
  if (n !== 1 || INVARIANT.has(lower) || lower.includes(" ")) return lower;
  if (lower.endsWith("ies")) return `${lower.slice(0, -3)}y`;
  if (lower.endsWith("ses") || lower.endsWith("xes") || lower.endsWith("ches") || lower.endsWith("shes")) return lower.slice(0, -2);
  if (lower.endsWith("s") && !lower.endsWith("ss")) return lower.slice(0, -1);
  return lower;
}

const nameOf = (names, kind, id) => {
  const src = names?.[kind];
  if (!src) return null;
  const v = src instanceof Map ? src.get(String(id)) : src[String(id)];
  if (!v) return null;
  return typeof v === "string" ? v : v.name || null;
};

/**
 * What a pool is called, for n units: "jacket"/"jackets" (one category or collection), the product's own name (one
 * product), else "item"/"items".
 * names: { products: {id: name|{name,price}}, categories: {id: name}, collections: {id: name} } (objects or Maps)
 */
export function poolNoun(type, poolIds, names, n) {
  if (poolIds.length === 1) {
    if (type === "product") {
      const nm = nameOf(names, "products", poolIds[0]);
      if (nm) return nm;
    } else if (type === "category" || type === "collection") {
      const nm = nameOf(names, type === "category" ? "categories" : "collections", poolIds[0]);
      if (nm) return countNoun(nm, n);
    }
  }
  return n === 1 ? "item" : "items";
}

/** "from Jackets" / "from Jackets, Coats" / "of any product" / "of Bomber Jacket". */
export function poolPhrase(type, poolIds, names) {
  if (type === "all") return "from the whole store";
  const kind = type === "product" ? "products" : type === "category" ? "categories" : "collections";
  const list = poolIds.map((id) => nameOf(names, kind, id) || (type === "product" ? "a chosen product" : `a chosen ${type}`));
  if (!list.length) return type === "product" ? "from (no products chosen yet)" : `from (no ${kind} chosen yet)`;
  const shown = list.length > 3 ? `${list.slice(0, 3).join(", ")} and ${list.length - 3} more` : list.join(", ");
  return `from ${shown}`;
}

/** "free" / "50% off" / "$20 off". */
export function offWord(cfg, currency = "USD") {
  if (cfg.discountType === "percentage" && cfg.discountValue < 100) return `${cfg.discountValue}% off`;
  if (cfg.discountType === "fixed") return `${money(cfg.discountValue, currency)} off`;
  return "free";
}

const capText = (cfg, currency) => (cfg.maxFreeValue !== null ? ` (worth up to ${money(cfg.maxFreeValue, currency)})` : "");

function giftNames(cfg, names) {
  const list = cfg.getIds.map((id) => nameOf(names, "products", id)).filter(Boolean);
  if (!list.length) return "the gift";
  if (list.length === 1) return list[0];
  return `${list.slice(0, -1).join(", ")} or ${list[list.length - 1]}`;
}

/** Storefront badge: "Buy 2, get 1 free", "Buy 2 jackets, get a free Cap", "Buy 2 jackets, get 1 cap 50% off". */
export function bogoBadge(config, names, currency = "USD") {
  const cfg = config && config.mode ? config : normalizeBogoConfig(config);
  const B = cfg.buyQty;
  const G = cfg.getQty;
  const off = offWord(cfg, currency);
  const cap = cfg.maxFreeValue !== null ? ` (up to ${money(cfg.maxFreeValue, currency)} off)` : "";
  if (cfg.mode === "gift") {
    const buyN = cfg.buyType === "all" ? "" : ` ${poolNoun(cfg.buyType, cfg.buyIds, names, B)}`;
    const gift = giftNames(cfg, names);
    const what = off === "free" ? (G === 1 ? `a free ${gift}` : `${G} free ${gift}`) : `${G === 1 ? "" : `${G} × `}${gift} ${off}`;
    return `Buy ${B}${buyN}, get ${what}${cap}`;
  }
  const sameish = cfg.sameProduct || cfg.getType === "all" || (cfg.buyType === cfg.getType && cfg.buyIds.join() === cfg.getIds.join());
  if (sameish) {
    return off === "free" ? `Buy ${B}, get ${G} free${cap}` : `Buy ${B}, get ${G} ${off}${cap}`;
  }
  const buyN = cfg.buyType === "all" ? "" : ` ${poolNoun(cfg.buyType, cfg.buyIds, names, B)}`;
  const getN = poolNoun(cfg.getType, cfg.getIds, names, G);
  return `Buy ${B}${buyN}, get ${G} ${getN} ${off}${cap}`;
}

/**
 * The admin's plain-English summary of a rule, e.g.
 * "Buy 2 items from Jackets, get the cheapest of 3 free (worth up to $150). Repeats: 6 items → 2 free, max 2 per order."
 */
export function bogoSummary(config, names, currency = "USD") {
  const cfg = config && config.mode ? config : normalizeBogoConfig(config);
  const B = cfg.buyQty;
  const G = cfg.getQty;
  const off = offWord(cfg, currency);
  const offPhrase = off === "free" ? "free" : `at ${off}`;
  const which = cfg.pick === "cheapest" ? "cheapest" : "most expensive";
  const itemsWord = (n) => (n === 1 ? "item" : "items");
  let main;
  let repeatUnit = "items";
  if (cfg.mode === "gift") {
    main = `Buy ${B} ${itemsWord(B)} ${poolPhrase(cfg.buyType, cfg.buyIds, names)}, get ${G === 1 ? "" : `${G} × `}${giftNames(cfg, names)} ${offPhrase}${capText(cfg, currency)}. If the gift isn't in the cart, the shopper is offered to add it (choosing the size).`;
  } else if (cfg.sameProduct) {
    main = `Buy ${B} of the same product ${poolPhrase(cfg.buyType, cfg.buyIds, names)} (any size), get ${G === 1 ? `the ${which} of ${B + G}` : `the ${G} ${which} of ${B + G}`} of that product ${offPhrase}${capText(cfg, currency)}.`;
  } else if (cfg.getType === "all" || (cfg.buyType === cfg.getType && cfg.buyIds.join() === cfg.getIds.join())) {
    main = `Buy ${B} ${itemsWord(B)} ${poolPhrase(cfg.buyType, cfg.buyIds, names)}, get ${G === 1 ? `the ${which} of ${B + G}` : `the ${G} ${which} of ${B + G}`} ${offPhrase}${capText(cfg, currency)}.`;
  } else {
    main = `Buy ${B} ${itemsWord(B)} ${poolPhrase(cfg.buyType, cfg.buyIds, names)}, get ${G === 1 ? `the ${which} item` : `the ${G} ${which} items`} ${poolPhrase(cfg.getType, cfg.getIds, names)} ${offPhrase}${capText(cfg, currency)}.`;
    repeatUnit = "bought";
  }
  let repeat;
  if (!cfg.repeat) {
    repeat = "Once per order.";
  } else {
    const sets = cfg.maxFreeItems !== null ? Math.max(2, Math.ceil(cfg.maxFreeItems / G)) : 2;
    const free2 = Math.min(sets * G, cfg.maxFreeItems ?? Infinity);
    const gotWord = cfg.mode === "gift" ? `${free2} free gift${free2 === 1 ? "" : "s"}` : `${free2} ${off === "free" ? "free" : off}`;
    const count = cfg.mode === "gift" || repeatUnit === "bought" ? `${sets * B} bought` : `${sets * (B + G)} items`;
    repeat = `Repeats: ${count} → ${gotWord}${cfg.maxFreeItems !== null ? `, max ${cfg.maxFreeItems} free per order` : ""}.`;
  }
  return `${main} ${repeat}`;
}

/**
 * A worked example with real prices, e.g. "Cart: $300 + $250 + $200 → the $200 one is free, customer pays $550."
 * @param catalog [{ _id, name, price, categories, collections }] the store's products (admin product list)
 * @returns string|null (null when no products match the rule yet)
 */
export function bogoExample(config, catalog = [], names, currency = "USD") {
  const cfg = config && config.mode ? config : normalizeBogoConfig(config);
  if (!isBogoConfigured(cfg)) return null;
  const asLine = (p) => ({ productId: String(p._id ?? p.id), price: Number(p.price) || 0, quantity: 1, categories: p.categories || [], collections: p.collections || [], name: p.name });
  const priced = (catalog || []).filter((p) => Number(p?.price) > 0).map(asLine);
  const buyPool = priced.filter((l) => lineInPool(l, cfg.buyType, cfg.buyIds)).sort((a, b) => b.price - a.price);
  if (!buyPool.length) return null;
  const pickN = (pool, n) => Array.from({ length: n }, (_, i) => ({ ...pool[Math.min(i, pool.length - 1)] }));

  let lines;
  if (cfg.mode === "gift") {
    const gift = priced.find((l) => cfg.getIds.includes(l.productId));
    if (!gift) return null;
    lines = [...pickN(buyPool, cfg.buyQty), ...pickN([gift], cfg.getQty)];
  } else if (cfg.sameProduct) {
    lines = pickN([buyPool[0]], cfg.buyQty + cfg.getQty);
  } else {
    const getPool = priced.filter((l) => lineInPool(l, cfg.getType, cfg.getIds)).sort((a, b) => b.price - a.price);
    if (!getPool.length) return null;
    const overlap = cfg.getType === "all" || buyPool.some((l) => lineInPool(l, cfg.getType, cfg.getIds));
    lines = overlap && getPool.every((l) => lineInPool(l, cfg.buyType, cfg.buyIds))
      ? pickN(buyPool, cfg.buyQty + cfg.getQty)
      : [...pickN(buyPool, cfg.buyQty), ...pickN(getPool.filter((l) => !lineInPool(l, cfg.buyType, cfg.buyIds)).length ? getPool.filter((l) => !lineInPool(l, cfg.buyType, cfg.buyIds)) : getPool, cfg.getQty)];
  }
  const res = computeBogo(lines, cfg);
  const total = lines.reduce((s, l) => s + l.price, 0);
  const cart = lines.map((l) => (cfg.mode === "gift" && cfg.getIds.includes(l.productId) ? `${l.name} ${money(l.price, currency)}` : money(l.price, currency))).join(" + ");
  if (!res.freeUnits.length) return `Cart: ${cart} → nothing free, customer pays ${money(total, currency)}.`;
  const parts = res.freeUnits.map((u) => {
    const label = cfg.mode === "gift" ? lines[u.lineIndex].name : `the ${money(u.price, currency)} one`;
    return round2(u.discount) >= round2(u.price) ? `${label} is free` : `${money(u.discount, currency)} off ${label}`;
  });
  return `Cart: ${cart} → ${parts.join(", ")}, customer pays ${money(total - res.discount, currency)}.`;
}

/**
 * The cart nudge for a BOGO result, e.g. "Add 1 more jacket to get the cheapest one free", or null.
 * @param result computeBogo's result
 */
export function bogoNudgeText(config, result, names, currency = "USD") {
  const cfg = config && config.mode ? config : normalizeBogoConfig(config);
  const n = result?.nudge;
  if (!n || !(n.need > 0)) return null;
  const G = cfg.getQty;
  const off = offWord(cfg, currency);
  const which = cfg.pick === "cheapest" ? "cheapest" : "most expensive";
  const tail = off === "free" ? "free" : off;
  if (n.kind === "same") {
    const prod = nameOf(names, "products", n.productId) || "of the same product";
    return `Add ${n.need} more ${prod} to get ${n.another ? (G === 1 ? "another one" : `another ${G}`) : G === 1 ? "one" : G} ${tail}`;
  }
  if (cfg.mode === "gift") {
    const gift = giftNames(cfg, names);
    const buyN = poolNoun(cfg.buyType, cfg.buyIds, names, n.need);
    return `Add ${n.need} more ${buyN} to get ${n.another ? "another " : "a "}${off === "free" ? `free ${gift}` : `${gift} ${off}`}`;
  }
  if (n.kind === "both") {
    const buyN = poolNoun(cfg.buyType, cfg.buyIds, names, n.need);
    const what = G === 1 ? `the ${which} one` : `the ${G} ${which}`;
    return `Add ${n.need} more ${buyN} to get ${n.another ? `another ${G === 1 ? "one" : G} ${tail}` : `${what} ${tail}`}`;
  }
  const getN = poolNoun(cfg.getType, cfg.getIds, names, n.kind === "get" ? n.need : (n.alsoGet || 1));
  if (n.kind === "get") return `Add ${n.need} ${getN} to get ${n.need === 1 ? "it" : "them"} ${tail}`;
  const buyN = poolNoun(cfg.buyType, cfg.buyIds, names, n.need);
  if (n.alsoGet > 0) return `Add ${n.need} more ${buyN} and ${n.alsoGet} ${getN} to get the ${getN} ${tail}`;
  return `Add ${n.need} more ${buyN} to get ${G === 1 ? "a" : G} ${poolNoun(cfg.getType, cfg.getIds, names, G)} ${tail}`;
}
