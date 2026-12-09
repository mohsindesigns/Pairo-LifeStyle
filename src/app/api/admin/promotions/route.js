import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import Promotion from "@/models/Promotion";
import { NextResponse } from "next/server";
import HistoryService from "@/lib/promotionEngine/HistoryService";
import Validator from "@/lib/promotionEngine/Validator";
import { syncPromotionToStripe } from "@/lib/promotionEngine/StripeSync";
import { cache } from "@/lib/cache";
import { can } from "@/lib/rbac";
import { revalidatePath } from "next/cache";

// Automatic promotions change storefront prices (src/lib/storefrontPricing.js, read by the root layout): refresh the
// cached pages right away when one is saved, paused, archived or deleted.
function refreshStorefront() {
  try { revalidatePath("/", "layout"); } catch (err) { console.error("[Promotions] revalidate failed:", err.message); }
}


// Fields the server owns — never let a client set them via the request body. Otherwise a
// staff user could reset a coupon's used-count (usageLimits.currentTotalUses), forge its
// analytics, or hijack its Stripe linkage.
function stripServerManagedFields(data) {
  if (!data || typeof data !== "object") return data;
  const { _id, analytics, stripeCouponId, stripePromotionCodeId, stripeSyncStatus, stripeSyncError, stripeSyncKey, createdAt, updatedAt, ...safe } = data;
  if (safe.usageLimits && typeof safe.usageLimits === "object") {
    const { currentTotalUses, ...restUsage } = safe.usageLimits;
    safe.usageLimits = restUsage;
  }
  return safe;
}

export async function GET(req) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user.isStaff) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!can(session.user, "promotions.view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await dbConnect();
  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status');
    // includeArchived=1 also returns archived (trashed) promotions, for the list's Trash view.
    const includeArchived = searchParams.get('includeArchived') === '1';

    const query = includeArchived ? {} : {
        adminStatus: { $ne: 'Archived' }
    };
    
    if (status && status !== 'All') {
      query.adminStatus = status;
    }

    const promotions = await Promotion.find(query).sort({ priority: -1, createdAt: -1 });
    return NextResponse.json(promotions);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user.isStaff) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!can(session.user, "promotions.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await dbConnect();
  try {
    const data = await req.json();
    
    if (!data.title) {
        return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }

    const promotionData = stripServerManagedFields(data);

    // Server-side enforcement of the same checks the admin editor shows client-side (e.g. a
    // product/category/collection target must have at least one targetId) — the client check
    // is easy to bypass (devtools, a direct API call, a UI bug), and a promotion that skips
    // it can silently discount the entire cart instead of the intended scope.
    const validation = Validator.validate(promotionData);
    if (!validation.isValid) {
      return NextResponse.json({ error: validation.errors[0]?.message || "Invalid promotion configuration", errors: validation.errors }, { status: 400 });
    }

    const promotion = await Promotion.create(promotionData);

    // Initial History
    await HistoryService.recordRevision(promotion, {
        adminName: session.user.name || session.user.email,
        summary: "Initial Creation"
    });
    await HistoryService.logAction('CREATE', promotion._id, {
        adminName: session.user.name || session.user.email
    });

    const stripeState = await syncPromotionToStripe(promotion);
    Object.assign(promotion, stripeState);
    await promotion.save();

    refreshStorefront();
    return NextResponse.json(promotion, { status: 201 });
  } catch (error) {
    console.error("Promotion Create Error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

// PATCH: toggle adminStatus of a single promotion (Active ↔ Draft)
export async function PATCH(req) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user.isStaff) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!can(session.user, "promotions.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  await dbConnect();
  try {
    const { promotionId, adminStatus } = await req.json();
    if (!promotionId || !adminStatus) {
      return NextResponse.json({ error: "promotionId and adminStatus required" }, { status: 400 });
    }
    const oldPromo = await Promotion.findById(promotionId);
    if (!oldPromo) {
      return NextResponse.json({ error: "Promotion not found" }, { status: 404 });
    }
    const promotion = await Promotion.findByIdAndUpdate(promotionId, { $set: { adminStatus } }, { new: true });

    const diff = HistoryService.generateDiff(oldPromo.toObject(), promotion.toObject());
    if (diff.length > 0) {
      await HistoryService.recordRevision(promotion, { adminName: session.user.name || session.user.email });
      await HistoryService.logAction('UPDATE', promotionId, { adminName: session.user.name || session.user.email }, diff);
    }

    const stripeState = await syncPromotionToStripe(promotion);
    Object.assign(promotion, stripeState);
    await promotion.save();

    await cache.clearActivePromotionCache();

    refreshStorefront();
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

// DELETE: bulk-deactivate ALL active automatic promotions (fixes the surprise-discount bug)
export async function DELETE(req) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user.isStaff) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!can(session.user, "promotions.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  await dbConnect();
  try {
    const affected = await Promotion.find({ isAutomatic: true, adminStatus: "Active" }).select("_id title");

    const result = await Promotion.updateMany(
      { isAutomatic: true, adminStatus: "Active" },
      { $set: { adminStatus: "Draft" } }
    );

    await cache.clearActivePromotionCache();

    for (const promo of affected) {
      try {
        await HistoryService.logAction('UPDATE', promo._id, { adminName: session.user.name || session.user.email }, [
          { field: 'adminStatus', oldValue: 'Active', newValue: 'Draft' }
        ]);
      } catch (e) {
        console.error("[Bulk Deactivate Audit Log Error]", e);
      }
    }

    refreshStorefront();
    return NextResponse.json({
      success: true,
      deactivated: result.modifiedCount,
      message: `${result.modifiedCount} automatic promotion(s) deactivated.`
    });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

