import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import Discount from "@/models/Discount";
import Customer from "@/models/Customer";
import Product from "@/models/Product";
import Category from "@/models/Category";
import { NextResponse } from "next/server";

import { can } from "@/lib/rbac";
import { syncDiscountToStripe, deactivateDiscountStripeCode } from "@/lib/discountStripeSync";
import { sendCouponAssignedEmail } from "@/lib/email";
import { copyCodeCandidate } from "@/components/admin/discounts/couponUtils";
import { normalizeCountdownInput } from "@/lib/saleCountdown";
import { SALE_COLOR_RE, DEFAULT_SALE_COLOR } from "@/lib/displayPricing";
import { revalidatePath } from "next/cache";

// The countdown banner is read by the root layout (cached for 60s): refresh it right away when a coupon changes.
function refreshStorefront() {
  try { revalidatePath("/", "layout"); } catch (err) { console.error("[Discounts] revalidate failed:", err.message); }
}

// Storefront sale colour (Discount.saleColor): #rrggbb, blank means the default red. Returns null when invalid.
function parseSaleColor(v) {
  const s = String(v ?? "").trim();
  if (!s) return DEFAULT_SALE_COLOR;
  return SALE_COLOR_RE.test(s) ? s.toUpperCase() : null;
}

// Verify session is staff AND (when a permission is given) holds that permission.
// Coupons live under the "promotions" permission module — previously any staff role
// could create/edit/delete coupons regardless of their assigned permissions.
async function checkAuth(permission = null) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user.isStaff) {
    return null;
  }
  if (permission && !can(session.user, permission)) {
    return null;
  }
  return session;
}

// Parses the admin-facing comma/newline-separated email input into a clean,
// deduped, lowercased list — this is the full target audience for a coupon
// restricted to specific customers, regardless of whether any of them have
// a registered account yet.
function parseEmailList(emailsInput) {
  if (!emailsInput || typeof emailsInput !== "string") return [];
  const emails = emailsInput.split(/[,\n]/).map(e => e.trim().toLowerCase()).filter(Boolean);
  return [...new Set(emails)];
}

// Resolves whichever of those emails already have a registered Customer account into
// ObjectIds, for Discount.specificCustomers (used for fast ID-based matching when that
// customer is logged in at checkout — see couponValidator.js). An email with no account
// yet is NOT an error: it still gets stored on Discount.specificCustomerEmails and is
// still matched at checkout by email, and still gets the notification email below — an
// admin can legitimately target someone who's never signed up.
async function resolveCustomerIds(emails) {
  if (!emails.length) return [];
  const customers = await Customer.find({ email: { $in: emails } }).select("_id");
  return customers.map(c => c._id);
}

// Emails everyone in `targetEmails` who hasn't already been notified for this coupon,
// but only when the coupon is actually active — an admin building out a draft coupon
// with a customer list shouldn't trigger emails until they flip it on. Returns the
// updated notified-list; best-effort (a failed send is logged, not thrown) so one bad
// address never blocks saving the coupon.
async function notifyNewCouponRecipients(discount, targetEmails, alreadyNotified) {
  // Mirrors discountStripeSync.js's hasStarted check — a coupon with isActive:true but a
  // future startDate isn't actually usable yet, so don't email a code that would fail at
  // checkout. Left un-notified (not added to notifiedCustomerEmails) so a later save of
  // this coupon, once startDate has passed, still catches and sends it then.
  const hasStarted = !discount.startDate || new Date(discount.startDate) <= new Date();
  if (!discount.isActive || !hasStarted || targetEmails.length === 0) return alreadyNotified;
  const notifiedSet = new Set(alreadyNotified);
  const toNotify = targetEmails.filter(e => !notifiedSet.has(e));
  if (toNotify.length === 0) return alreadyNotified;

  await Promise.all(toNotify.map(async (email) => {
    try {
      await sendCouponAssignedEmail(email, discount);
      notifiedSet.add(email);
    } catch (err) {
      console.error(`[Discounts] Failed to notify ${email} of coupon ${discount.code}:`, err.message);
    }
  }));
  return [...notifiedSet];
}

export async function GET(req) {
  const session = await checkAuth("promotions.view");
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await dbConnect();
  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status") || "All"; // All, Active, Expired, Trash
    const search = searchParams.get("search");

    const now = new Date();
    const query = {};

    // 1. Status Filter
    if (status === "Trash") {
      query.isDeleted = true;
    } else {
      query.isDeleted = { $ne: true };
      if (status === "Active") {
        query.isActive = true;
        query.$and = [
          {
            $or: [
              { endDate: { $exists: false } },
              { endDate: null },
              { endDate: { $gte: now } }
            ]
          },
          {
            $or: [
              { startDate: { $exists: false } },
              { startDate: null },
              { startDate: { $lte: now } }
            ]
          }
        ];
      } else if (status === "Expired") {
        query.endDate = { $lt: now };
      }
    }

    // 2. Search Filter
    if (search) {
      // Matched literally and length-capped (the text is typed by the user, never a pattern).
      const term = String(search).trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { code: { $regex: term, $options: "i" } },
        { type: { $regex: term, $options: "i" } }
      ];
    }

    const discounts = await Discount.find(query)
      .populate("specificCustomers", "email")
      .populate("specificProducts", "name image images price sku slug")
      .populate("specificCategories", "name slug")
      .sort({ createdAt: -1 });

    // 3. Stats Calculation
    const [allCount, activeCount, expiredCount, trashCount] = await Promise.all([
      Discount.countDocuments({ isDeleted: { $ne: true } }),
      Discount.countDocuments({
        isDeleted: { $ne: true },
        isActive: true,
        $and: [
          {
            $or: [
              { endDate: { $exists: false } },
              { endDate: null },
              { endDate: { $gte: now } }
            ]
          },
          {
            $or: [
              { startDate: { $exists: false } },
              { startDate: null },
              { startDate: { $lte: now } }
            ]
          }
        ]
      }),
      Discount.countDocuments({ isDeleted: { $ne: true }, endDate: { $lt: now } }),
      Discount.countDocuments({ isDeleted: true })
    ]);

    return NextResponse.json({
      discounts,
      stats: {
        allCount,
        activeCount,
        expiredCount,
        trashCount
      }
    });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req) {
  const session = await checkAuth("promotions.manage");
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await dbConnect();
  try {
    const body = await req.json();
    
    if (!body.code || !body.value) {
      return NextResponse.json({ error: "Code and value are required fields." }, { status: 400 });
    }

    let codeUpper = String(body.code).toUpperCase().trim();
    const isDuplicate = body.duplicate === true;

    if (isDuplicate) {
      // Duplicate: derive a unique "<CODE>-COPY", "<CODE>-COPY-2", … code here on the
      // server (checked against every coupon, including Trash) instead of trusting a
      // client-made random suffix.
      let found = null;
      for (let n = 1; n <= 100; n++) {
        const candidate = copyCodeCandidate(codeUpper, n);
        if (!(await Discount.exists({ code: candidate }))) { found = candidate; break; }
      }
      if (!found) {
        return NextResponse.json({ error: `Could not find a free copy code for "${codeUpper}".` }, { status: 400 });
      }
      codeUpper = found;
    }

    // Check uniqueness (across all, including Trash, due to DB index uniqueness constraints)
    const existing = isDuplicate ? null : await Discount.findOne({ code: codeUpper });
    if (existing) {
      if (existing.isDeleted) {
        return NextResponse.json({ error: `Coupon code "${codeUpper}" already exists in Trash. Please restore or permanently delete it first.` }, { status: 400 });
      } else {
        return NextResponse.json({ error: `Coupon code "${codeUpper}" already exists.` }, { status: 400 });
      }
    }

    // Expiry date end-of-day normalization — constructed via the local Date
    // constructor (not setUTCHours) so "2026-09-10" resolves to the end of
    // that calendar date in the server's own timezone, not an arbitrary UTC
    // offset that can cut the coupon off hours before the admin's local midnight.
    let expiryDate = null;
    if (body.endDate && body.endDate !== "") {
      const [y, m, d] = body.endDate.split("-").map(Number);
      expiryDate = new Date(y, m - 1, d, 23, 59, 59, 999);
    }

    let startDate = null;
    if (body.startDate && body.startDate !== "") {
      const [y, m, d] = body.startDate.split("-").map(Number);
      startDate = new Date(y, m - 1, d, 0, 0, 0, 0);
    }

    // Valid ObjectId checks
    const isValidObjectId = (id) => typeof id === 'string' && /^[0-9a-fA-F]{24}$/.test(id);

    const rawSpecificProducts = Array.isArray(body.specificProducts) ? body.specificProducts : [];
    const specificProducts = rawSpecificProducts.map(p => (typeof p === 'object' && p?._id ? String(p._id) : String(p))).filter(Boolean);
    for (const prodId of specificProducts) {
      if (!isValidObjectId(prodId)) {
        return NextResponse.json({ error: `Product ID "${prodId}" is not a valid 24-character hex ID.` }, { status: 400 });
      }
    }

    const rawSpecificCategories = Array.isArray(body.specificCategories) ? body.specificCategories : [];
    const specificCategories = rawSpecificCategories.map(c => (typeof c === 'object' && c?._id ? String(c._id) : String(c))).filter(Boolean);
    for (const catId of specificCategories) {
      if (!isValidObjectId(catId)) {
        return NextResponse.json({ error: `Category ID "${catId}" is not a valid 24-character hex ID.` }, { status: 400 });
      }
    }

    const specificCustomerEmails = parseEmailList(body.specificCustomerEmails);
    const specificCustomers = await resolveCustomerIds(specificCustomerEmails);

    // Sanitize values to prevent CastErrors. Only admin-editable fields are read from the
    // body — server-managed fields (isDeleted, usageCount, stripe* sync fields,
    // notifiedCustomerEmails, redeemedFingerprints, timestamps) are never taken from it.
    const data = {
      code: codeUpper,
      type: body.type || "percentage",
      value: Number(body.value),
      minPurchase: (body.minPurchase !== "" && body.minPurchase !== null && body.minPurchase !== undefined) ? Number(body.minPurchase) : 0,
      usageLimit: (body.usageLimit && body.usageLimit !== "") ? Number(body.usageLimit) : null,
      startDate,
      endDate: expiryDate,
      // A duplicate always starts inactive so it can't go live (or email customers) by accident.
      isActive: isDuplicate ? false : (body.isActive !== undefined ? !!body.isActive : true),
      firstOrderOnly: body.firstOrderOnly !== undefined ? !!body.firstOrderOnly : false,
      userRegistrationRequired: body.userRegistrationRequired !== undefined ? !!body.userRegistrationRequired : false,
      newsletterSubscribedOnly: body.newsletterSubscribedOnly !== undefined ? !!body.newsletterSubscribedOnly : false,
      specificProducts,
      specificCategories,
      // Blank/omitted = unlimited (null); the admin form now surfaces an explicit "Unlimited" toggle
      usagePerUserLimit: (body.usagePerUserLimit !== undefined && body.usagePerUserLimit !== "" && body.usagePerUserLimit !== null) ? Number(body.usagePerUserLimit) : null,
      maxDiscountAmount: (body.maxDiscountAmount !== undefined && body.maxDiscountAmount !== "" && body.maxDiscountAmount !== null) ? Number(body.maxDiscountAmount) : null,
      minQuantity: (body.minQuantity !== undefined && body.minQuantity !== "" && body.minQuantity !== null) ? Number(body.minQuantity) : 0,
      excludeSaleItems: body.excludeSaleItems !== undefined ? !!body.excludeSaleItems : false,
      // "Combine with Promotions & BOGO" (src/lib/discountStacking.js). Off unless switched on.
      combineWithPromotions: body.combineWithPromotions !== undefined ? !!body.combineWithPromotions : false,
      specificCustomers,
      specificCustomerEmails,
      oneRedemptionPerDevice: body.oneRedemptionPerDevice !== undefined ? !!body.oneRedemptionPerDevice : false,
      // Site-wide automatic discount (src/lib/autoDiscount.js). A duplicate never starts automatic.
      autoApply: isDuplicate ? false : !!body.autoApply,
      autoApplyLabel: String(body.autoApplyLabel || "").trim().slice(0, 60)
    };

    if (body.saleColor !== undefined) {
      const color = parseSaleColor(body.saleColor);
      if (!color) return NextResponse.json({ error: "Sale colour must be a hex colour like #C8102E." }, { status: 400 });
      data.saleColor = color;
    }

    // Countdown banner (src/lib/saleCountdown.js). A duplicate never starts with its banner on.
    if (body.countdown !== undefined) {
      const cd = normalizeCountdownInput(body.countdown);
      if (cd.error) return NextResponse.json({ error: cd.error }, { status: 400 });
      data.countdown = { ...cd.value, enabled: isDuplicate ? false : cd.value.enabled };
    }
    if (data.countdown?.enabled && !expiryDate) {
      return NextResponse.json({ error: "The countdown banner needs a coupon expiry date to count down to." }, { status: 400 });
    }

    if (data.type === "percentage" && data.value > 100) {
      return NextResponse.json({ error: "Percentage discount value cannot exceed 100%." }, { status: 400 });
    }

    if (isNaN(data.value) || data.value <= 0) {
      return NextResponse.json({ error: "Coupon value must be a valid number greater than 0." }, { status: 400 });
    }
    if (isNaN(data.minPurchase) || data.minPurchase < 0) {
      return NextResponse.json({ error: "Minimum purchase requirement must be a non-negative number." }, { status: 400 });
    }
    if (data.usageLimit !== null && (isNaN(data.usageLimit) || data.usageLimit <= 0)) {
      return NextResponse.json({ error: "Usage limit must be a positive number." }, { status: 400 });
    }
    if (data.usagePerUserLimit !== null && (isNaN(data.usagePerUserLimit) || data.usagePerUserLimit <= 0)) {
      return NextResponse.json({ error: "Usage limit per user must be a positive number." }, { status: 400 });
    }
    if (data.maxDiscountAmount !== null && (isNaN(data.maxDiscountAmount) || data.maxDiscountAmount <= 0)) {
      return NextResponse.json({ error: "Max discount cap must be a positive number." }, { status: 400 });
    }
    if (isNaN(data.minQuantity) || data.minQuantity < 0) {
      return NextResponse.json({ error: "Minimum quantity must be a non-negative number." }, { status: 400 });
    }
    if (data.startDate && data.endDate && data.startDate > data.endDate) {
      return NextResponse.json({ error: "Start date must be before the expiry date." }, { status: 400 });
    }

    const discount = await Discount.create(data);

    const stripeState = await syncDiscountToStripe(discount);
    Object.assign(discount, stripeState);
    discount.notifiedCustomerEmails = await notifyNewCouponRecipients(discount, specificCustomerEmails, []);
    await discount.save();

    refreshStorefront();
    return NextResponse.json(discount, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PUT(req) {
  const session = await checkAuth("promotions.manage");
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await dbConnect();
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Missing coupon ID." }, { status: 400 });

    const body = await req.json();

    const discount = await Discount.findById(id);
    if (!discount) return NextResponse.json({ error: "Coupon not found." }, { status: 404 });

    // Handle Restore
    if (body.restore) {
      discount.isDeleted = false;
      discount.deletedAt = null;
      const stripeState = await syncDiscountToStripe(discount);
      Object.assign(discount, stripeState);
      await discount.save();
      refreshStorefront();
      return NextResponse.json(discount);
    }

    // Normal Update / Quick Edit Sanitization
    // Check type and value validations
    const nextType = body.type !== undefined ? body.type : discount.type;
    const nextValue = body.value !== undefined ? Number(body.value) : discount.value;
    if (nextType === "percentage" && nextValue > 100) {
      return NextResponse.json({ error: "Percentage discount value cannot exceed 100%." }, { status: 400 });
    }

    if (body.code !== undefined) {
      const codeUpper = body.code.toUpperCase().trim();
      if (codeUpper !== discount.code) {
        const existing = await Discount.findOne({ code: codeUpper });
        if (existing) {
          if (existing.isDeleted) {
            return NextResponse.json({ error: `Coupon code "${codeUpper}" already exists in Trash.` }, { status: 400 });
          } else {
            return NextResponse.json({ error: `Coupon code "${codeUpper}" already exists.` }, { status: 400 });
          }
        }
      }
      discount.code = codeUpper;
    }

    if (body.type !== undefined) discount.type = body.type;
    
    if (body.value !== undefined) {
      const val = Number(body.value);
      if (isNaN(val) || val <= 0) {
        return NextResponse.json({ error: "Coupon value must be a valid number greater than 0." }, { status: 400 });
      }
      discount.value = val;
    }

    if (body.minPurchase !== undefined) {
      const minP = (body.minPurchase !== "" && body.minPurchase !== null) ? Number(body.minPurchase) : 0;
      if (isNaN(minP) || minP < 0) {
        return NextResponse.json({ error: "Minimum purchase requirement must be a non-negative number." }, { status: 400 });
      }
      discount.minPurchase = minP;
    }

    if (body.usageLimit !== undefined) {
      const limit = (body.usageLimit && body.usageLimit !== "") ? Number(body.usageLimit) : null;
      if (limit !== null && (isNaN(limit) || limit <= 0)) {
        return NextResponse.json({ error: "Usage limit must be a positive number." }, { status: 400 });
      }
      discount.usageLimit = limit;
    }

    if (body.endDate !== undefined) {
      if (body.endDate && body.endDate !== "") {
        const [y, m, d] = body.endDate.split("-").map(Number);
        discount.endDate = new Date(y, m - 1, d, 23, 59, 59, 999);
      } else {
        discount.endDate = null;
      }
    }

    if (body.startDate !== undefined) {
      if (body.startDate && body.startDate !== "") {
        const [y, m, d] = body.startDate.split("-").map(Number);
        discount.startDate = new Date(y, m - 1, d, 0, 0, 0, 0);
      } else {
        discount.startDate = null;
      }
    }

    if (discount.startDate && discount.endDate && discount.startDate > discount.endDate) {
      return NextResponse.json({ error: "Start date must be before the expiry date." }, { status: 400 });
    }

    const isValidObjectId = (id) => typeof id === 'string' && /^[0-9a-fA-F]{24}$/.test(id);

    if (body.autoApply !== undefined) discount.autoApply = !!body.autoApply;
    if (body.autoApplyLabel !== undefined) discount.autoApplyLabel = String(body.autoApplyLabel || "").trim().slice(0, 60);
    if (body.saleColor !== undefined) {
      const color = parseSaleColor(body.saleColor);
      if (!color) return NextResponse.json({ error: "Sale colour must be a hex colour like #C8102E." }, { status: 400 });
      discount.saleColor = color;
    }
    if (body.countdown !== undefined) {
      const cd = normalizeCountdownInput(body.countdown);
      if (cd.error) return NextResponse.json({ error: cd.error }, { status: 400 });
      discount.countdown = cd.value;
    }
    if (discount.countdown?.enabled && !discount.endDate) {
      return NextResponse.json({ error: "The countdown banner needs a coupon expiry date to count down to." }, { status: 400 });
    }
    if (body.firstOrderOnly !== undefined) discount.firstOrderOnly = !!body.firstOrderOnly;
    if (body.userRegistrationRequired !== undefined) discount.userRegistrationRequired = !!body.userRegistrationRequired;
    if (body.newsletterSubscribedOnly !== undefined) discount.newsletterSubscribedOnly = !!body.newsletterSubscribedOnly;
    
    if (body.specificProducts !== undefined) {
      const rawProds = Array.isArray(body.specificProducts) ? body.specificProducts : [];
      const prods = rawProds.map(p => (typeof p === 'object' && p?._id ? String(p._id) : String(p))).filter(Boolean);
      for (const prodId of prods) {
        if (!isValidObjectId(prodId)) {
          return NextResponse.json({ error: `Product ID "${prodId}" is not a valid 24-character hex ID.` }, { status: 400 });
        }
      }
      discount.specificProducts = prods;
    }
    
    if (body.specificCategories !== undefined) {
      const rawCats = Array.isArray(body.specificCategories) ? body.specificCategories : [];
      const cats = rawCats.map(c => (typeof c === 'object' && c?._id ? String(c._id) : String(c))).filter(Boolean);
      for (const catId of cats) {
        if (!isValidObjectId(catId)) {
          return NextResponse.json({ error: `Category ID "${catId}" is not a valid 24-character hex ID.` }, { status: 400 });
        }
      }
      discount.specificCategories = cats;
    }
    if (body.usagePerUserLimit !== undefined) {
      // Blank/null = unlimited, surfaced via the admin form's "Unlimited" toggle
      const limitPerUser = (body.usagePerUserLimit !== "" && body.usagePerUserLimit !== null) ? Number(body.usagePerUserLimit) : null;
      if (limitPerUser !== null && (isNaN(limitPerUser) || limitPerUser <= 0)) {
        return NextResponse.json({ error: "Usage limit per user must be a positive number." }, { status: 400 });
      }
      discount.usagePerUserLimit = limitPerUser;
    }

    if (body.maxDiscountAmount !== undefined) {
      const cap = (body.maxDiscountAmount !== "" && body.maxDiscountAmount !== null) ? Number(body.maxDiscountAmount) : null;
      if (cap !== null && (isNaN(cap) || cap <= 0)) {
        return NextResponse.json({ error: "Max discount cap must be a positive number." }, { status: 400 });
      }
      discount.maxDiscountAmount = cap;
    }

    if (body.minQuantity !== undefined) {
      const minQty = (body.minQuantity !== "" && body.minQuantity !== null) ? Number(body.minQuantity) : 0;
      if (isNaN(minQty) || minQty < 0) {
        return NextResponse.json({ error: "Minimum quantity must be a non-negative number." }, { status: 400 });
      }
      discount.minQuantity = minQty;
    }

    if (body.excludeSaleItems !== undefined) discount.excludeSaleItems = !!body.excludeSaleItems;
    if (body.combineWithPromotions !== undefined) discount.combineWithPromotions = !!body.combineWithPromotions;
    if (body.oneRedemptionPerDevice !== undefined) discount.oneRedemptionPerDevice = !!body.oneRedemptionPerDevice;

    // The admin form always re-submits the full current email list on every save (even one
    // touching an unrelated field like minPurchase), so "body.specificCustomerEmails is
    // present" can't be the notify trigger — that would mass-resend the assigned-coupon
    // email to an existing coupon's entire customer list on its very next unrelated edit.
    // Instead: diff against what was actually stored before this request, and only notify
    // emails that are genuinely new to the list in this edit, or the whole current list when
    // this request is the one actually flipping the coupon on.
    const previousEmails = new Set(discount.specificCustomerEmails || []);
    const wasActive = discount.isActive;
    let newlyAddedEmails = [];

    if (body.specificCustomerEmails !== undefined) {
      const emails = parseEmailList(body.specificCustomerEmails);
      const invalidEmail = emails.find((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
      if (invalidEmail) {
        return NextResponse.json({ error: `"${invalidEmail}" doesn't look like a valid email address.` }, { status: 400 });
      }
      newlyAddedEmails = emails.filter((e) => !previousEmails.has(e));
      discount.specificCustomerEmails = emails;
      discount.specificCustomers = await resolveCustomerIds(emails);
    }

    if (body.isActive !== undefined) {
      discount.isActive = body.isActive;
    }
    const isBeingActivatedNow = !wasActive && discount.isActive === true;

    const stripeState = await syncDiscountToStripe(discount);
    Object.assign(discount, stripeState);

    const audienceToNotify = isBeingActivatedNow
      ? (discount.specificCustomerEmails || [])
      : newlyAddedEmails;
    discount.notifiedCustomerEmails = await notifyNewCouponRecipients(
      discount,
      audienceToNotify,
      discount.notifiedCustomerEmails || []
    );
    await discount.save();
    refreshStorefront();
    return NextResponse.json(discount);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(req) {
  const session = await checkAuth("promotions.manage");
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await dbConnect();
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Missing coupon ID." }, { status: 400 });

    const permanent = searchParams.get("permanent") === "1";

    const discount = await Discount.findById(id);
    if (!discount) return NextResponse.json({ error: "Coupon not found." }, { status: 404 });

    if (permanent) {
      // Permanent delete only from the Trash, so a live coupon can't be destroyed in one step.
      if (!discount.isDeleted) {
        return NextResponse.json({ error: "Move the coupon to Trash before deleting it permanently." }, { status: 409 });
      }
      await deactivateDiscountStripeCode(discount);
      await Discount.findByIdAndDelete(id);
      return NextResponse.json({ success: true, message: "Coupon permanently deleted." });
    }

    if (discount.isDeleted) {
      return NextResponse.json({ success: true, message: "Coupon is already in Trash." });
    }

    // Soft delete (move to Trash)
    discount.isDeleted = true;
    discount.deletedAt = new Date();
    await deactivateDiscountStripeCode(discount);
    await discount.save();
    refreshStorefront();
    return NextResponse.json({ success: true, message: "Coupon moved to Trash." });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
