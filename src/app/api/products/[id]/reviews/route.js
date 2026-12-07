import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import Product from "@/models/Product";
import Review from "@/models/Review";
import Order from "@/models/Order";
import { sanitizeText, sanitizeObject } from "@/lib/sanitize";
import { toPublicReview } from "@/lib/publicReviewData";
import { cleanReviewMedia } from "@/lib/reviewMedia";
import mongoose from "mongoose";
import { getClientIp, checkRateLimit } from "@/lib/rateLimit";

/**
 * Spam Scoring Engine
 * Evaluates suspicious metadata and patterns to auto-flag spam reviews.
 */
function calculateSpamScore(title, comment) {
  let score = 0;
  const text = `${title || ""} ${comment || ""}`;

  // 1. Link Check: links are very spammy
  if (/https?:\/\/[^\s]+/i.test(text)) {
    score += 5;
  }

  // 2. Excessive Caps lock
  const letters = text.replace(/[^a-zA-Z]/g, "");
  if (letters.length > 10) {
    const caps = letters.replace(/[^A-Z]/g, "");
    if (caps.length / letters.length > 0.7) {
      score += 3;
    }
  }

  // 3. Repeated Characters (e.g. "soooooooo good!!!!!!!")
  if (/(.)\1{4,}/.test(text)) {
    score += 2;
  }

  // 4. Profanity / Blacklisted words
  const blacklisted = ["spam", "buy", "discount", "cheap", "pills", "viagra", "casino", "free", "url", "click"];
  const words = text.toLowerCase().split(/\s+/);
  const hits = words.filter(w => blacklisted.includes(w));
  if (hits.length > 0) {
    score += hits.length * 2;
  }

  return score;
}

export async function GET(req, { params }) {
  try {
    const resolvedParams = await params;
    const { id: paramId } = resolvedParams;

    const { searchParams } = new URL(req.url);
    const page = parseInt(searchParams.get("page")) || 1;
    const limit = parseInt(searchParams.get("limit")) || 5;
    const sortType = searchParams.get("sort") || "newest"; // newest, highest_rated, lowest_rated, most_helpful
    const cursor = searchParams.get("cursor"); // Base64 encoded cursor

    await dbConnect();

    const product = await Product.findOne({
      $or: [
        { _id: mongoose.isValidObjectId(paramId) ? paramId : null },
        { id: /^\d+$/.test(paramId) ? parseInt(paramId) : -1 },
        { slug: paramId }
      ],
      isDeleted: { $ne: true }
    }).select("_id rating reviewCount ratingBreakdown name").lean();

    if (!product) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    let sort = { createdAt: -1 };
    if (sortType === "highest_rated") {
      sort = { rating: -1, createdAt: -1 };
    } else if (sortType === "lowest_rated") {
      sort = { rating: 1, createdAt: -1 };
    } else if (sortType === "most_helpful") {
      sort = { helpfulVotes: -1, createdAt: -1 };
    }

    // Base query for approved reviews
    const query = {
      productId: product._id,
      status: "Approved",
      isDeleted: { $ne: true }
    };

    // Calculate total count for statistics
    const total = await Review.countDocuments(query);
    const totalPages = Math.ceil(total / limit);

    // Apply cursor-based pagination query override if present
    if (cursor) {
      try {
        const decoded = JSON.parse(Buffer.from(cursor, "base64").toString("utf-8"));
        if (sortType === "newest") {
          query.createdAt = { $lt: new Date(decoded.createdAt) };
        } else if (sortType === "highest_rated") {
          query.$or = [
            { rating: { $lt: decoded.rating } },
            { rating: decoded.rating, createdAt: { $lt: new Date(decoded.createdAt) } }
          ];
        } else if (sortType === "lowest_rated") {
          query.$or = [
            { rating: { $gt: decoded.rating } },
            { rating: decoded.rating, createdAt: { $lt: new Date(decoded.createdAt) } }
          ];
        } else if (sortType === "most_helpful") {
          query.$or = [
            { helpfulVotes: { $lt: decoded.helpfulVotes } },
            { helpfulVotes: decoded.helpfulVotes, createdAt: { $lt: new Date(decoded.createdAt) } }
          ];
        }
      } catch (err) {
        console.error("Cursor decoding error:", err);
      }
    }

    const reviewsQuery = Review.find(query).sort(sort);
    if (!cursor) {
      reviewsQuery.skip((page - 1) * limit);
    }

    const reviews = await reviewsQuery.limit(limit).lean();

    // Only used to tell the signed-in visitor which reviews are theirs (so they get an Edit button).
    const viewerSession = await getServerSession(authOptions).catch(() => null);
    const viewer = viewerSession?.user?.id ? { id: viewerSession.user.id, email: viewerSession.user.email } : null;

    let nextCursor = null;
    if (reviews.length === limit) {
      const lastReview = reviews[reviews.length - 1];
      const nextObj = {
        _id: lastReview._id.toString(),
        createdAt: lastReview.createdAt,
        rating: lastReview.rating,
        helpfulVotes: lastReview.helpfulVotes
      };
      nextCursor = Buffer.from(JSON.stringify(nextObj)).toString("base64");
    }

    return NextResponse.json({
      reviews: reviews.map((review) => toPublicReview(review, viewer)),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        nextCursor
      },
      stats: {
        rating: product.rating || 0,
        reviewCount: product.reviewCount || 0,
        ratingBreakdown: product.ratingBreakdown || { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 }
      }
    });
  } catch (error) {
    console.error("[Reviews]", error);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}

// The order that makes a review a "verified purchase": a non-cancelled order with this product,
// placed by the signed-in customer, or matching the order number + email a guest typed in.
async function findPurchase(productId, { userId, orderNumber, email }) {
  const base = { "items.productId": productId, isDeleted: { $ne: true }, status: { $nin: ["Cancelled", "Refunded"] } };
  if (userId) {
    const own = await Order.findOne({ ...base, "customer.userId": userId }).sort({ createdAt: -1 }).select("_id").lean();
    if (own) return own;
  }
  if (typeof orderNumber === "string" && orderNumber.trim() && email) {
    const num = orderNumber.trim().replace(/^#/, "").slice(0, 40);
    return Order.findOne({ ...base, orderNumber: num, "customer.email": email }).select("_id").lean();
  }
  return null;
}

export async function POST(req, { params }) {
  try {
    const session = await getServerSession(authOptions);
    // Staff (signed in to the admin) can add as many reviews as they need. Shoppers get a
    // generous per-IP limit: many people can share one IP (an office, a mobile carrier).
    const isStaff = Boolean(session?.user?.isStaff);
    if (!isStaff) {
      const limited = await checkRateLimit(req, { limit: 30, window: 600, keyPrefix: "REVIEW_POST" });
      if (!limited.success) {
        return NextResponse.json({ error: "Too many reviews sent. Please wait a few minutes and try again." }, { status: 429 });
      }
    }
    const rawBody = await req.json().catch(() => ({}));
    const body = sanitizeObject(rawBody);
    const resolvedParams = await params;
    const { id: paramId } = resolvedParams;

    const { rating, title, comment, customerName, recommend, guestEmail, email, orderNumber, media } = body;

    if (!rating || rating < 1 || rating > 5) {
      return NextResponse.json({ error: "Invalid rating value (must be between 1 and 5)" }, { status: 400 });
    }

    if (!customerName || customerName.trim() === "") {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }

    await dbConnect();

    // 1. Fetch the Product
    const product = await Product.findOne({
      $or: [
        { _id: mongoose.isValidObjectId(paramId) ? paramId : null },
        { id: /^\d+$/.test(paramId) ? parseInt(paramId) : -1 },
        { slug: paramId }
      ],
      isDeleted: { $ne: true }
    }).select("_id name").lean();

    if (!product) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    // session.user.email is normally guaranteed (it's the same email used to log in), but a
    // session created before this field existed on the JWT, or any other edge case that leaves
    // it empty, must not crash into a raw Mongoose "customerEmail is required" error — fall back
    // to a submitted guestEmail if present, otherwise ask the shopper to re-authenticate.
    const checkEmail = session
      ? (session.user.email?.toLowerCase().trim() || email?.toLowerCase().trim() || guestEmail?.toLowerCase().trim() || "")
      : (email?.toLowerCase().trim() || guestEmail?.toLowerCase().trim() || "");

    if (!checkEmail) {
      return NextResponse.json({ error: "We couldn't verify your account email. Please log out and log back in, then try again." }, { status: 400 });
    }

    const ip = getClientIp(req);
    const userAgent = req.headers.get("user-agent") || "unknown";

    // 2. Spam scoring check
    const spamScore = calculateSpamScore(title, comment);
    const isSpam = spamScore >= 5;

    // 3. Profanity Masking & Anti-XSS Sanitization
    const { siteConfig } = await import("@/config/siteConfig");
    const profanityList = siteConfig.reviews?.profanityList || [];
    const maskProfanity = (text) => {
      if (!text) return "";
      let masked = text;
      profanityList.forEach(word => {
        const regex = new RegExp(`\\b\\w*${word}\\w*\\b`, "gi");
        masked = masked.replace(regex, (match) => "*".repeat(match.length));
      });
      return masked;
    };

    const sanitizedTitle = maskProfanity(sanitizeText(title || ""));
    const sanitizedComment = maskProfanity(sanitizeText(comment || ""));

    // 4. Review Creation - new reviews always require admin approval (never auto-approved)
    const reviewStatus = isSpam ? "Spam" : "Pending";

    // "Verified purchase" only when a real order backs it (it used to be set on every review).
    // Staff reviews are not tied to an order, so the one-review-per-order rule never blocks them.
    const purchase = isStaff ? null : await findPurchase(product._id, { userId: session?.user?.id, orderNumber, email: checkEmail });

    const review = await Review.create({
      productId: product._id,
      customerId: session && !isStaff ? session.user.id : null,
      orderId: purchase?._id || new mongoose.Types.ObjectId(),
      rating,
      title: sanitizedTitle,
      comment: sanitizedComment,
      customerName: sanitizeText(customerName.trim()),
      customerEmail: checkEmail,
      status: reviewStatus,
      recommend: recommend !== false,
      media: cleanReviewMedia(media), // only files uploaded through /api/reviews/upload
      verifiedPurchase: Boolean(purchase),
      ipAddress: ip,
      userAgent,
      spamScore
    });

    // The stored review (email, IP, spam score...) is not echoed back: the page reloads the public list itself.
    return NextResponse.json({
      success: true,
      message: "Review created successfully.",
      review: { _id: review._id, status: review.status }
    });
  } catch (error) {
    if (error?.code === 11000) {
      return NextResponse.json({ error: "You've already reviewed this product for that order." }, { status: 409 });
    }
    console.error("[Review POST]", error);
    return NextResponse.json({ error: "Your review could not be saved. Please try again." }, { status: 500 });
  }
}

export async function PUT(req, { params }) {
  try {
    const session = await getServerSession(authOptions);

    // Editing a review requires being logged in as its owner. There is no reliable way to
    // verify a guest's identity after the fact (the guest email at submission time is
    // client-supplied and unverified), so guest-submitted reviews cannot be edited later.
    // A session without an id must not pass the ownership test below (undefined === undefined on guest reviews).
    if (!session?.user?.id) {
      return NextResponse.json({ error: "You must be logged in to edit a review." }, { status: 401 });
    }

    const rawBody = await req.json().catch(() => ({}));
    const body = sanitizeObject(rawBody);
    const { reviewId, rating, title, comment, recommend } = body;

    if (!reviewId || !mongoose.isValidObjectId(reviewId)) {
      return NextResponse.json({ error: "Invalid review ID" }, { status: 400 });
    }

    if (!rating || rating < 1 || rating > 5) {
      return NextResponse.json({ error: "Invalid rating value (must be between 1 and 5)" }, { status: 400 });
    }

    await dbConnect();

    const review = await Review.findById(reviewId);
    if (!review || review.isDeleted) {
      return NextResponse.json({ error: "Review not found" }, { status: 404 });
    }

    // Verify ownership
    const isOwner = review.customerId?.toString() === session.user.id ||
      review.customerEmail?.toLowerCase() === session.user.email?.toLowerCase();
    if (!isOwner) {
      return NextResponse.json({ error: "Unauthorized. You do not own this review." }, { status: 403 });
    }

    // 2. Profanity Masking & Sanitization
    const { siteConfig } = await import("@/config/siteConfig");
    const profanityList = siteConfig.reviews?.profanityList || [];
    const maskProfanity = (text) => {
      if (!text) return "";
      let masked = text;
      profanityList.forEach(word => {
        const regex = new RegExp(`\\b\\w*${word}\\w*\\b`, "gi");
        masked = masked.replace(regex, (match) => "*".repeat(match.length));
      });
      return masked;
    };

    const spamScore = calculateSpamScore(title, comment);
    const sanitizedTitle = maskProfanity(sanitizeText(title || ""));
    const sanitizedComment = maskProfanity(sanitizeText(comment || ""));

    review.rating = rating;
    review.title = sanitizedTitle;
    review.comment = sanitizedComment;
    review.recommend = recommend !== false;
    review.spamScore = spamScore;
    // Changed wording is checked again before it shows on the shop.
    if (review.status === "Approved") review.status = "Pending";

    await review.save();

    // Recalculate aggregates
    try {
      const { aggregateProductRatings } = await import("@/lib/review-aggregator");
      await aggregateProductRatings(review.productId);
    } catch (aggErr) {
      console.error("Aggregation error:", aggErr);
    }

    return NextResponse.json({
      success: true,
      message: "Review updated successfully.",
      review: { _id: review._id, status: review.status }
    });
  } catch (error) {
    console.error("[Reviews]", error);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
