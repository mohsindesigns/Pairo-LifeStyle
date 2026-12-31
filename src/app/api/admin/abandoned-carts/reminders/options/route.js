import { NextResponse } from "next/server";
import dbConnect from "@/lib/db";
import Product from "@/models/Product";
import Category from "@/models/Category";
import Discount from "@/models/Discount";
import { staff, errorResponse } from "@/lib/cartReminders/admin";
import { PERSONAL_SOURCE } from "@/lib/cartReminders/discounts";
import { sampleCart, loadCartLines, buildTags } from "@/lib/cartReminders/render";
import { getMarketingSettings } from "@/lib/marketing/settings";
import { marketingBaseUrl } from "@/lib/marketing/tokens";
import { getStoreCurrency } from "@/lib/storeCurrency-server";

export const dynamic = "force-dynamic";

/**
 * GET: the choices of the editor (products, categories, coupons other than personal codes) and the
 * sample values the visual builder shows for the cart merge tags.
 */
export async function GET() {
  const { res } = await staff("orders.view");
  if (res) return res;
  try {
    await dbConnect();
    const [products, categories, coupons] = await Promise.all([
      Product.find({ isDeleted: { $ne: true } }).select("name status").sort({ name: 1 }).limit(1000).lean(),
      Category.find({ isDeleted: { $ne: true } }).select("name").sort({ name: 1 }).limit(500).lean(),
      Discount.find({ isDeleted: { $ne: true }, isActive: true, source: { $nin: [PERSONAL_SOURCE, "review-reward"] } }).select("code type value endDate").sort({ createdAt: -1 }).limit(500).lean(),
    ]);
    const cart = await sampleCart();
    const tags = buildTags({
      cart,
      lines: await loadCartLines(cart),
      discount: { code: "SARAH15", label: "15% off", expiresAt: new Date(Date.now() + 48 * 3_600_000) },
      settings: await getMarketingSettings(),
      checkoutUrl: `${marketingBaseUrl()}/checkout`,
      currency: await getStoreCurrency(),
    });
    delete tags.cart_items_text;
    return NextResponse.json({
      sampleTags: { ...tags, store_address: tags.store_address || "[Business street address], [City], [ST] [ZIP]", unsubscribe_link: "#" },
      products: products.map((p) => ({ _id: p._id, name: p.name, status: p.status })),
      categories: categories.map((c) => ({ _id: c._id, name: c.name })),
      coupons: coupons.map((c) => ({ _id: c._id, code: c.code, type: c.type, value: c.value, endDate: c.endDate })),
    });
  } catch (err) {
    return errorResponse(err);
  }
}
