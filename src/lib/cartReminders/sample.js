import dbConnect from "@/lib/db";
import Discount from "@/models/Discount";
import { getMarketingSettings } from "@/lib/marketing/settings";
import { marketingBaseUrl } from "@/lib/marketing/tokens";
import { cleanReminder } from "./validate";
import { cartSavings } from "./pricing";
import { loadCartLines, buildTags, renderForCart, sampleCart, sampleDiscount } from "./render";
import { getStoreCurrency } from "@/lib/storeCurrency-server";

/**
 * Renders an email from the editor (saved or not) with sample cart data: two published products,
 * shopper "Sarah", a sample code. Used by Preview and Send test email.
 * @returns {Promise<{ subject, preheader, html, settings }>}  html keeps {{unsubscribe_url}}
 */
export async function renderSample(body) {
  await dbConnect();
  const reminder = cleanReminder({ name: "Preview", subject: "Preview", ...body });
  const settings = await getMarketingSettings();
  const cart = await sampleCart();
  const lines = await loadCartLines(cart);
  const coupon = reminder.discount.mode === "coupon" && reminder.discount.couponId ? await Discount.findById(reminder.discount.couponId).lean() : null;
  const currency = await getStoreCurrency();
  const discount = sampleDiscount(reminder, { coupon, currency });
  const savings = discount ? null : await cartSavings(cart, lines);
  const tags = buildTags({ cart, lines, discount, savings, settings, checkoutUrl: `${marketingBaseUrl()}/checkout`, currency });
  const out = await renderForCart(reminder, { tags, settings });
  return { ...out, settings };
}
