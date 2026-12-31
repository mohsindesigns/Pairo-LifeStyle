"use client";

// Coupon form pieces about how a sale looks to shoppers:
//   - SaleColorField: Discount.saleColor (the discounted price and sale badge colour on the storefront);
//   - ExcludeSaleItemsField: the excludeSaleItems checkbox, worded so its effect is obvious, with a live example;
//   - CombineWithPromotionsField: "Combine with Promotions & BOGO" (Discount.combineWithPromotions), with a live
//     example worked out by the same stacking rules checkout uses (src/lib/discountStacking.js);
//   - SalePreview: "How shoppers will see it", computed with the storefront's own price helper
//     (src/lib/displayPricing.js) on a sample product, so it shows exactly what cards and the product page will.
import ColorPicker from "@/components/ui/ColorPicker";
import { DEFAULT_SALE_COLOR, getDisplayPricing, saleTone, contrastRatio, offText } from "@/lib/displayPricing";
import { formatMoney, currencySymbol } from "@/lib/money";
import { useStoreCurrency } from "@/lib/useStoreCurrency";

const PRESETS = [
  { hex: DEFAULT_SALE_COLOR, name: "Sale red (default)" },
  { hex: "#111111", name: "Black" },
  { hex: "#2B1A12", name: "Brand brown" },
];
const PALETTE = [DEFAULT_SALE_COLOR, "#111111", "#2B1A12", "#B45309", "#15803D", "#1D4ED8", "#7C3AED", "#DB2777"];

const SAMPLE = { _id: "sample", price: 250, compareAtPrice: 300, categories: [] };
// A live automatic promotion for the examples: 20% off, sure to apply, and allowing coupons on its items (a promotion
// has its own "Combine with coupons" setting; stacking needs both).
const SAMPLE_PROMO = {
  id: "sample-promo", title: "Promotion", kind: "price", guaranteed: true, unconditional: true, discountsLines: true,
  combineWithCoupons: true, action: { type: "percentage_discount", target: "cart", value: 20 }, targets: [{ type: "all" }],
};
const SAMPLE_PROMO_ITEM = { _id: "sample-promo-item", price: 250, compareAtPrice: null, categories: [] };
// "$250" / "Rs 70,000": the samples and results in the store currency.
const money = (n, currency = "USD") => `${currencySymbol(currency)}${formatMoney(n, currency)}`;

/** The coupon form's values as the public coupon shape the storefront gets (src/lib/autoDiscount.js publicAutoDiscount). */
export function couponFormToPublic(formData) {
  const num = (v) => (v === "" || v === null || v === undefined || Number.isNaN(Number(v)) ? 0 : Number(v));
  return {
    code: formData.code || "SAMPLE",
    label: (formData.autoApplyLabel || "").trim() || "Site-wide sale",
    type: formData.type === "fixed" ? "fixed" : "percentage",
    value: num(formData.value),
    minPurchase: num(formData.minPurchase),
    minQuantity: num(formData.minQuantity),
    maxDiscountAmount: formData.maxDiscountAmount === "" || formData.maxDiscountAmount === null || formData.maxDiscountAmount === undefined ? null : num(formData.maxDiscountAmount),
    startDate: null,
    endDate: null,
    // The preview shows a product the coupon covers; the product/category lists only decide which products those are.
    productIds: [],
    categoryIds: [],
    excludeSaleItems: !!formData.excludeSaleItems,
    combineWithPromotions: !!formData.combineWithPromotions,
    firstOrderOnly: !!formData.firstOrderOnly,
    userRegistrationRequired: !!formData.userRegistrationRequired,
    newsletterSubscribedOnly: !!formData.newsletterSubscribedOnly,
    customersOnly: !!String(formData.specificCustomerEmails || "").trim(),
    perCustomerLimit: formData.unlimitedPerCustomer || formData.usagePerUserLimit === "" ? null : num(formData.usagePerUserLimit) || null,
    perDevice: !!formData.oneRedemptionPerDevice,
    saleColor: formData.saleColor || DEFAULT_SALE_COLOR,
  };
}

export function SaleColorField({ value, onChange }) {
  const current = (value || DEFAULT_SALE_COLOR).toUpperCase();
  const tone = saleTone(current);
  const ratio = contrastRatio(tone.color, "#ffffff");
  return (
    <div className="wp-frow">
      <label htmlFor="coupon-sale-color" className="wp-flabel">Sale colour</label>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <ColorPicker
          id="coupon-sale-color"
          value={current.toLowerCase()}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          palette={PALETTE}
          style={{ width: 44, height: 32, padding: 0, border: "1px solid var(--wp-border)", borderRadius: 3, background: "#fff" }}
        />
        <code>{current}</code>
        {PRESETS.map((p) => (
          <button
            key={p.hex}
            type="button"
            title={p.name}
            aria-label={`Use ${p.name}`}
            aria-pressed={current === p.hex.toUpperCase()}
            onClick={() => onChange(p.hex.toUpperCase())}
            style={{
              width: 24, height: 24, borderRadius: "50%", background: p.hex, cursor: "pointer",
              border: current === p.hex.toUpperCase() ? "2px solid var(--wp-accent, #2271b1)" : "1px solid var(--wp-border, #c3c4c7)",
              boxShadow: current === p.hex.toUpperCase() ? "0 0 0 2px #fff inset" : "none",
            }}
          />
        ))}
      </span>
      <span className="wp-hint">
        Colour of the sale price and the sale badge on product cards, the product page, the cart and the checkout.
        Crossed-out prices stay grey.
        {tone.adjusted && ` This colour is light on white (${ratio.toFixed(1)}:1), so prices use a darker shade of it (${tone.text.toUpperCase()}) to stay readable.`}
      </span>
    </div>
  );
}

export function ExcludeSaleItemsField({ formData, onChange }) {
  const currency = useStoreCurrency();
  const pub = couponFormToPublic(formData);
  const off = pub.value > 0 ? offText(pub.type, pub.value, currency) : (pub.type === "fixed" ? `${currencySymbol(currency)}X off` : "X% off");
  // What the sample sale item costs with the coupon taking part (its per-item math only, conditions aside).
  const fullPrice = pub.type === "percentage" && pub.value > 0
    ? getDisplayPricing(SAMPLE, { autoDiscount: { ...pub, excludeSaleItems: false, minPurchase: 0, minQuantity: 0, firstOrderOnly: false, userRegistrationRequired: false, newsletterSubscribedOnly: false, customersOnly: false, maxDiscountAmount: null }, promotions: [] }, { currency }).final
    : null;

  let example;
  if (pub.type === "percentage") {
    example = formData.excludeSaleItems
      ? `Regular ${money(300, currency)}, sale ${money(250, currency)} → stays ${money(250, currency)}; only full-price items get ${off}.`
      : `Regular ${money(300, currency)}, sale ${money(250, currency)} → shoppers pay ${fullPrice !== null ? money(fullPrice, currency) : "less"} with ${off}.`;
  } else {
    example = formData.excludeSaleItems
      ? `Items already on sale don't count toward the ${off}; only full-price items in the cart do.`
      : `Items already on sale count toward the ${off} like any other item.`;
  }
  return (
    <div className="wp-frow">
      <span className="wp-flabel">Items already on sale</span>
      <label className="wp-check">
        <input type="checkbox" checked={!!formData.excludeSaleItems} onChange={(e) => onChange(e.target.checked)} />
        <span>Don&rsquo;t apply this coupon to items already on sale</span>
      </label>
      <span className="wp-hint">
        &ldquo;On sale&rdquo; means the product (or variant) has a regular price higher than its price. Example: {example}
      </span>
    </div>
  );
}

/** The coupon's per-item math only (the sample is priced as if every condition were met). */
function unconditional(pub) {
  return { ...pub, minPurchase: 0, minQuantity: 0, firstOrderOnly: false, userRegistrationRequired: false, newsletterSubscribedOnly: false, customersOnly: false, maxDiscountAmount: null };
}

export function CombineWithPromotionsField({ formData, onChange }) {
  const currency = useStoreCurrency();
  const pub = couponFormToPublic(formData);
  const off = pub.value > 0 ? offText(pub.type, pub.value, currency) : (pub.type === "fixed" ? `${currencySymbol(currency)}X off` : "X% off");
  const on = !!formData.combineWithPromotions;
  let example;
  if (pub.type === "percentage" && pub.value > 0) {
    // Worked out with the storefront's own price helper, i.e. checkout's stacking rules.
    const stacked = getDisplayPricing(SAMPLE_PROMO_ITEM, { autoDiscount: { ...unconditional(pub), excludeSaleItems: false, combineWithPromotions: true }, promotions: [SAMPLE_PROMO] }, { currency }).final;
    const alone = getDisplayPricing(SAMPLE_PROMO_ITEM, { autoDiscount: { ...unconditional(pub), excludeSaleItems: false, combineWithPromotions: false }, promotions: [SAMPLE_PROMO] }, { currency }).final;
    example = on
      ? `a ${money(250, currency)} item in a 20%-off promotion is ${money(200, currency)} after the promotion, then ${off} of that: shoppers pay ${money(stacked, currency)}. With “Buy 2, get 1 free”, the ${off} comes off what those items cost after the free one.`
      : `a ${money(250, currency)} item in a 20%-off promotion stays ${money(alone, currency)} (the promotion only); items without a promotion still get ${off}. Items in a “Buy 2, get 1 free” offer don’t get the coupon.`;
  } else {
    example = on
      ? `the ${off} comes off what the cart costs after promotions, items with a promotion included.`
      : `the ${off} comes off only the items that didn’t get a promotion (promotions and “Buy X, get Y” offers included).`;
  }
  return (
    <div className="wp-frow">
      <span className="wp-flabel">Promotions &amp; BOGO</span>
      <label className="wp-check">
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
        <span>Combine with Promotions &amp; BOGO: also apply this coupon to items that already got a promotion</span>
      </label>
      <span className="wp-hint">
        Promotions come off first; the coupon then works on what is left. When this is off, the coupon skips items that got
        a promotion discount (a whole “Buy 2, get 1 free” line counts) and still applies to the rest of the cart. The
        promotion must also allow it (its “Combine with coupons” setting). Minimum spend counts what the cart costs
        after promotions. Example: {example}
      </span>
    </div>
  );
}

/** Read-only preview of the sample product card / product page price with the form's current settings. */
export function SalePreview({ formData }) {
  const currency = useStoreCurrency();
  const pub = couponFormToPublic(formData);
  const tone = saleTone(pub.saleColor);
  const p = getDisplayPricing(SAMPLE, { autoDiscount: pub, promotions: [] }, { currency });
  const struck = [...(p.regular !== null ? [p.regular] : []), ...(p.promoApplied ? [p.sale] : [])];
  const fullPriceItem = getDisplayPricing({ ...SAMPLE, compareAtPrice: null, price: 300 }, { autoDiscount: pub, promotions: [] }, { currency });
  const promoItem = getDisplayPricing({ ...SAMPLE_PROMO_ITEM, price: 300 }, { autoDiscount: pub, promotions: [SAMPLE_PROMO] }, { currency });

  return (
    <div className="wp-frow">
      <span className="wp-flabel">How shoppers will see it</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <PreviewCard tone={tone} currency={currency} title={`Item on sale: regular ${money(300, currency)}, sale ${money(250, currency)}`} data={p} struckList={struck} />
          <PreviewCard tone={tone} currency={currency} title={`Full-price item: ${money(300, currency)}`} data={fullPriceItem} struckList={fullPriceItem.promoApplied ? [fullPriceItem.sale] : []} />
          <PreviewCard tone={tone} currency={currency} title={`${money(300, currency)} item in a 20%-off promotion that allows coupons`} data={promoItem} struckList={promoItem.promoApplied ? [promoItem.sale] : []} />
        </div>
        <span className="wp-hint" style={{ display: "block", marginTop: 6 }}>
          Product cards and the product page show this. A reduced price is shown only when checkout is sure to apply it;
          a minimum spend or quantity, first order only, signed-in or newsletter-only customers, chosen customers, or a cap
          one item already reaches turn it into a note instead. Fixed-amount sales are always shown as a note. If a
          product/category list is set, only those products show the sale. On items that get an automatic promotion,
          the coupon is added on top only when both this coupon and the promotion allow combining; otherwise those items
          show the promotion&rsquo;s price, and the rest of the store shows the coupon.
        </span>
      </div>
    </div>
  );
}

function PreviewCard({ tone, currency, title, data, struckList }) {
  return (
    <div style={{ border: "1px solid var(--wp-border, #dcdcde)", borderRadius: 4, padding: "10px 12px", background: "#fff", minWidth: 220, flex: "1 1 220px" }}>
      <div style={{ fontSize: 11, color: "#646970", textTransform: "uppercase", letterSpacing: ".05em", marginBottom: 6 }}>{title}</div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <strong style={{ fontSize: 20, color: data.promoApplied ? tone.text : "#1d2327" }}>{money(data.final, currency)}</strong>
        {struckList.map((v, i) => (
          <span key={i} style={{ textDecoration: "line-through", color: "#8c8f94", fontSize: 13 }}>{money(v, currency)}</span>
        ))}
      </div>
      {data.promoApplied && data.discountLabel && (
        <span style={{ display: "inline-block", marginTop: 6, background: tone.pillBg, color: tone.pillText, fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".04em", padding: "2px 8px", borderRadius: 4 }}>
          {data.discountLabel}
        </span>
      )}
      {[...data.notes].map((n) => (
        <div key={n} style={{ marginTop: 6, fontSize: 12, fontWeight: 600, color: tone.text }}>{n}</div>
      ))}
      {data.fineprint.length > 0 && <div style={{ marginTop: 4, fontSize: 11, color: "#646970" }}>{data.fineprint.join(" · ")}</div>}
      {!data.promoApplied && data.notes.length === 0 && (
        <div style={{ marginTop: 6, fontSize: 12, color: "#646970" }}>No sale shown on this item.</div>
      )}
    </div>
  );
}
