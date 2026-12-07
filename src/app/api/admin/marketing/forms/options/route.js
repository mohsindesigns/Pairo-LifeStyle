import { NextResponse } from "next/server";
import Discount from "@/models/Discount";
import MarketingList from "@/models/MarketingList";
import EmailAutomation from "@/models/EmailAutomation";
import SignupForm from "@/models/SignupForm";
import { requireMarketing, errorResponse } from "../../contacts/_lib/audience-server";

export const dynamic = "force-dynamic";

// GET /api/admin/marketing/forms/options -> what the form editor's pickers offer:
// { coupons: [{ _id, code, label }], lists: [{ _id, name }], automations: [{ _id, name, status }], forms: [{ _id, name, type, status }] }
export async function GET() {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    const [coupons, lists, automations, forms] = await Promise.all([
      Discount.find({ isDeleted: { $ne: true }, isActive: true, source: { $in: [null, ""] } })
        .select("code type value endDate")
        .sort({ createdAt: -1 })
        .limit(300)
        .lean(),
      MarketingList.find({ type: { $ne: "segment" } }).select("name").sort({ name: 1 }).lean(),
      EmailAutomation.find({}).select("name status trigger.type").sort({ name: 1 }).lean(),
      SignupForm.find({ isDeleted: { $ne: true } }).select("name type status").sort({ name: 1 }).lean(),
    ]);
    const now = Date.now();
    return NextResponse.json({
      coupons: coupons
        .filter((c) => !c.endDate || new Date(c.endDate).getTime() > now)
        .map((c) => ({ _id: String(c._id), code: c.code, label: `${c.code} (${c.type === "percentage" ? `${c.value}% off` : `${c.value} off`})` })),
      lists: lists.map((l) => ({ _id: String(l._id), name: l.name })),
      automations: automations.map((a) => ({ _id: String(a._id), name: a.name, status: a.status, trigger: a.trigger?.type || null })),
      forms: forms.map((f) => ({ _id: String(f._id), name: f.name, type: f.type, status: f.status })),
    });
  } catch (e) {
    return errorResponse(e, "forms.options");
  }
}
