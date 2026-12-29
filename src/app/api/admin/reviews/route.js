import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import Review from "@/models/Review";
import Product from "@/models/Product";
import { can } from "@/lib/rbac";
import { logAction } from "@/lib/audit";
import { resolveReviewSearchFilter } from "@/lib/reviewSearch";
import mongoose from "mongoose";

export async function GET(req) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || !session.user.isStaff) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!can(session.user, "reviews.view")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page")) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit")) || 10));
    
    // Filters
    const status = searchParams.get("status"); // Pending, Approved, Rejected, Spam, Featured, Trash, All
    const rating = searchParams.get("rating");
    const productId = searchParams.get("productId");
    const search = searchParams.get("search");
    const dateFrom = searchParams.get("dateFrom");
    const dateTo = searchParams.get("dateTo");

    await dbConnect();

    const query = {};
    if (status === "Trash") {
      query.isDeleted = true;
    } else {
      query.isDeleted = { $ne: true };
      if (status && status !== "All") {
        if (status === "Featured") {
          query.isFeatured = true;
        } else {
          query.status = status;
        }
      }
    }

    if (rating) {
      query.rating = parseInt(rating);
    }
    if (productId && mongoose.isValidObjectId(productId)) {
      query.productId = new mongoose.Types.ObjectId(productId);
    }
    // Every typed word must match the review text, reviewer, status, rating,
    // product (name / slug / SKU) or order number. See src/lib/reviewSearch.js.
    const searchFilter = await resolveReviewSearchFilter(search);
    if (searchFilter) {
      query.$and = searchFilter.$and;
    }
    if (dateFrom || dateTo) {
      query.createdAt = {};
      if (dateFrom) {
        query.createdAt.$gte = new Date(`${dateFrom}T00:00:00.000Z`);
      }
      if (dateTo) {
        query.createdAt.$lte = new Date(`${dateTo}T23:59:59.999Z`);
      }
    }

    const total = await Review.countDocuments(query);
    const totalPages = Math.ceil(total / limit);

    // Fetch reviews and populate Product info
    const reviews = await Review.find(query)
      .populate({
        path: "productId",
        select: "name slug images image price reviewCount"
      })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();

    const [pendingCount, approvedCount, rejectedCount, spamCount, trashCount, avgRatingResult] = await Promise.all([
      Review.countDocuments({ status: "Pending", isDeleted: { $ne: true } }),
      Review.countDocuments({ status: "Approved", isDeleted: { $ne: true } }),
      Review.countDocuments({ status: "Rejected", isDeleted: { $ne: true } }),
      Review.countDocuments({ status: "Spam", isDeleted: { $ne: true } }),
      Review.countDocuments({ isDeleted: true }),
      Review.aggregate([
        { $match: { status: "Approved", isDeleted: { $ne: true } } },
        { $group: { _id: null, avgRating: { $avg: "$rating" } } }
      ])
    ]);
    const averageRating = avgRatingResult.length > 0 ? avgRatingResult[0].avgRating : 0;
    const totalProcessed = approvedCount + rejectedCount + spamCount;
    const approvalRate = totalProcessed > 0 ? (approvedCount / totalProcessed) * 100 : 0;
    const totalReviews = pendingCount + totalProcessed;
    const spamRatio = totalReviews > 0 ? (spamCount / totalReviews) * 100 : 0;

    const stats = {
      averageRating: Math.round(averageRating * 10) / 10,
      pendingCount,
      approvedCount,
      rejectedCount,
      spamCount,
      trashCount,
      allCount: pendingCount + approvedCount + rejectedCount + spamCount,
      approvalRate: Math.round(approvalRate * 10) / 10,
      spamRatio: Math.round(spamRatio * 10) / 10
    };

    return NextResponse.json({
      reviews,
      pagination: {
        page,
        limit,
        total,
        totalPages
      },
      stats
    });
  } catch (error) {
    console.error("[admin/reviews GET]", error);
    return NextResponse.json({ error: "Could not load reviews" }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || !session.user.isStaff) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Moderate/Delete action requires reviews.moderate
    if (!can(session.user, "reviews.moderate")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await req.json();
    const { ids, action } = body; // ids: Array, action: 'approve' | 'reject' | 'spam' | 'delete' | 'restore' | 'delete_permanently'

    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json({ error: "No review IDs provided" }, { status: 400 });
    }

    if (!["approve", "reject", "spam", "delete", "restore", "delete_permanently"].includes(action)) {
      return NextResponse.json({ error: "Invalid action" }, { status: 400 });
    }

    await dbConnect();

    // Fetch reviews to get productIds before updating/deleting (needed for aggregations)
    const validIds = ids.filter((id) => mongoose.isValidObjectId(id));
    if (validIds.length !== ids.length) {
      return NextResponse.json({ error: "Invalid review ID" }, { status: 400 });
    }
    const reviewsToUpdate = await Review.find({ _id: { $in: ids } }).select("productId").lean();
    const productIdsToReaggregate = [...new Set(reviewsToUpdate.map(r => r.productId?.toString()).filter(Boolean))];

    let result;
    if (action === "delete_permanently") {
      // Permanent delete only for reviews already in Trash
      result = await Review.deleteMany({ _id: { $in: ids }, isDeleted: true });
    } else {
      let updateDoc = {};
      if (action === "approve") {
        updateDoc = { status: "Approved" };
      } else if (action === "reject") {
        updateDoc = { status: "Rejected" };
      } else if (action === "spam") {
        updateDoc = { status: "Spam" };
      } else if (action === "delete") {
        updateDoc = { isDeleted: true, deletedAt: new Date() };
      } else if (action === "restore") {
        updateDoc = { isDeleted: false, deletedAt: null, status: "Pending" };
      }
      result = await Review.updateMany(
        { _id: { $in: ids } },
        { $set: updateDoc }
      );
    }

    // Trigger aggregations for all affected products
    const { aggregateProductRatings } = await import("@/lib/review-aggregator");
    for (const prodId of productIdsToReaggregate) {
      await aggregateProductRatings(prodId);
    }

    // Log the audit event
    await logAction(req, session, `BULK_${action.toUpperCase()}_REVIEWS`, "reviews", {
      affectedCount: result.deletedCount ?? result.modifiedCount ?? 0,
      ids,
      message: `Bulk ${action} executed on ${result.deletedCount ?? result.modifiedCount ?? 0} reviews`
    });

    return NextResponse.json({
      success: true,
      modifiedCount: result.deletedCount ?? result.modifiedCount ?? 0
    });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
