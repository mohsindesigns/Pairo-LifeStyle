"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useSession } from "next-auth/react";
import {
  Star,
  ThumbsUp,
  ThumbsDown,
  Flag,
  CheckCircle,
  X,
  ChevronDown,
  ChevronUp,
  Edit2,
  UploadCloud,
  Loader
} from "lucide-react";
import { toast } from "react-hot-toast";
import { usePopup } from "@/context/PopupContext";
import ThemedSelect from "@/components/ui/ThemedSelect";

// Product page reviews (revamp): summary column (score, bars, write a review) beside the list, customer photos as a
// square grid, ink stars, square corners. Data, voting, reporting, editing and uploads are unchanged.
const DRAWER_OVERLAY = "fixed inset-0 bg-ink/40 z-[200] flex items-stretch justify-end";
const DRAWER_PANEL = "w-full max-w-xl bg-paper h-full p-6 md:p-10 flex flex-col justify-between overflow-y-auto animate-slide-in";
const LABEL = "pl-eyebrow block mb-2";

function Stars({ value = 0, className = "w-4 h-4" }) {
  const full = Math.round(Number(value) || 0);
  return (
    <span className="inline-flex gap-1" role="img" aria-label={`${(Number(value) || 0).toFixed(1)} out of 5 stars`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <Star key={i} className={`${className} ${i < full ? "fill-ink text-ink" : "fill-sand text-sand"}`} strokeWidth={1} aria-hidden="true" />
      ))}
    </span>
  );
}

function StarPicker({ value, onChange }) {
  return (
    <div className="flex gap-1" role="radiogroup" aria-label="Rating">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          role="radio"
          aria-checked={value === star}
          aria-label={`${star} star${star > 1 ? "s" : ""}`}
          onClick={() => onChange(star)}
          className="p-1 transition-transform hover:scale-110"
        >
          <Star className={`w-7 h-7 ${star <= value ? "fill-ink text-ink" : "fill-sand text-sand"}`} strokeWidth={1} />
        </button>
      ))}
    </div>
  );
}

export default function ProductReviews({ productId, productName, autoOpen = false }) {
  const { data: session } = useSession();
  const { showConfirm } = usePopup();
  
  // State variables
  const [reviews, setReviews] = useState([]);
  const [stats, setStats] = useState({ rating: 0, reviewCount: 0, ratingBreakdown: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } });
  const [pagination, setPagination] = useState({ page: 1, limit: 5, total: 0, totalPages: 1, nextCursor: null });
  const [sort, setSort] = useState("newest");
  const [loading, setLoading] = useState(true);
  
  // Review submission drawer state
  const [isFormOpen, setIsFormOpen] = useState(autoOpen);
  const [submitting, setSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    rating: 5,
    title: "",
    comment: "",
    customerName: session?.user?.name || "",
    email: session?.user?.email || "",
    recommend: true
  });

  // Customer edit review drawer state
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editingReviewId, setEditingReviewId] = useState(null);
  const [editFormData, setEditFormData] = useState({
    rating: 5,
    title: "",
    comment: "",
    recommend: true
  });

  // Mock File Upload State
  // Photos / videos attached to the review: { url, type, name } once uploaded, { uploading: true, name } while in progress.
  const [media, setMedia] = useState([]);
  const uploading = media.some((m) => m.uploading);
  const [dragActive, setDragActive] = useState(false);

  // Long review expand/collapse tracking
  const [expandedReviews, setExpandedReviews] = useState({});
  // Session voting prevention and loading
  const [votedReviews, setVotedReviews] = useState({});
  const [votingIds, setVotingIds] = useState({});

  // Sync logged in user name
  useEffect(() => {
    if (session?.user) {
      Promise.resolve().then(() => {
        setFormData(prev => ({ ...prev, customerName: prev.customerName || session.user.name || "", email: prev.email || session.user.email || "" }));
      });
    }
  }, [session]);
 
  // Sync autoOpen prop changes
  useEffect(() => {
    if (autoOpen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- open the form when the caller asks for it after mount
      setIsFormOpen(true);
    }
  }, [autoOpen]);

  // Fetch reviews from API
  const fetchReviews = useCallback(async (pageNumber = 1) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/products/${productId}/reviews?page=${pageNumber}&limit=5&sort=${sort}`);
      if (res.ok) {
        const data = await res.json();
        setReviews(data.reviews || []);
        setStats(data.stats || { rating: 0, reviewCount: 0, ratingBreakdown: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } });
        setPagination(data.pagination || { page: 1, limit: 5, total: 0, totalPages: 1, nextCursor: null });
      } else {
        toast.error("Failed to load reviews");
      }
    } catch (err) {
      console.error("Error fetching reviews:", err);
    } finally {
      setLoading(false);
    }
  }, [productId, sort]);

  useEffect(() => {
    Promise.resolve().then(() => fetchReviews(1));
  }, [fetchReviews]);

  // Form submit handler (POST)
  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);

    try {
      const submitBody = {
        rating: formData.rating,
        title: formData.title,
        comment: formData.comment,
        customerName: formData.customerName,
        email: formData.email,
        guestEmail: formData.email,
        recommend: formData.recommend,
        media: media.filter((m) => m.url).map(({ url, type }) => ({ url, type })),
      }

      const res = await fetch(`/api/products/${productId}/reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(submitBody)
      });

      const data = await res.json();

      if (res.ok) {
        toast.success("Thank you! Your review will appear on the site once our team has approved it.", { duration: 6000 });
        setIsFormOpen(false);
        setMedia([]);
        // Reset form
        setFormData({
          rating: 5,
          title: "",
          comment: "",
          customerName: session?.user?.name || "",
          email: session?.user?.email || "",
          recommend: true
        });
        fetchReviews(1);
      } else {
        toast.error(data.error || "Review eligibility check failed.");
      }
    } catch (err) {
      toast.error("Failed to submit review. Connection error.");
      console.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  // Form edit handler (PUT)
  const handleEditSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);

    try {
      const submitBody = {
        reviewId: editingReviewId,
        rating: editFormData.rating,
        title: editFormData.title,
        comment: editFormData.comment,
        recommend: editFormData.recommend
      };

      const res = await fetch(`/api/products/${productId}/reviews`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(submitBody)
      });

      const data = await res.json();

      if (res.ok) {
        toast.success(data.message || "Review updated successfully!");
        setIsEditOpen(false);
        setEditingReviewId(null);
        fetchReviews(1);
      } else {
        toast.error(data.error || "Failed to update review.");
      }
    } catch (err) {
      toast.error("Failed to edit review. Connection error.");
      console.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  // Helpful voting handler
  const handleVote = async (reviewId, type) => {
    if (votedReviews[reviewId]) {
      toast.error("You have already voted on this review.");
      return;
    }

    setVotingIds(prev => ({ ...prev, [reviewId]: true }));

    // Optimistic UI update
    setReviews(prev => prev.map(r => {
      if (r._id === reviewId) {
        return {
          ...r,
          helpfulVotes: type === "helpful" ? r.helpfulVotes + 1 : r.helpfulVotes,
          unhelpfulVotes: type === "unhelpful" ? r.unhelpfulVotes + 1 : r.unhelpfulVotes
        };
      }
      return r;
    }));
    setVotedReviews(prev => ({ ...prev, [reviewId]: type }));

    try {
      const res = await fetch(`/api/reviews/${reviewId}/vote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type })
      });

      if (!res.ok) {
        const data = await res.json();
        // Rollback on error
        setReviews(prev => prev.map(r => {
          if (r._id === reviewId) {
            return {
              ...r,
              helpfulVotes: type === "helpful" ? r.helpfulVotes - 1 : r.helpfulVotes,
              unhelpfulVotes: type === "unhelpful" ? r.unhelpfulVotes - 1 : r.unhelpfulVotes
            };
          }
          return r;
        }));
        setVotedReviews(prev => {
          const next = { ...prev };
          delete next[reviewId];
          return next;
        });
        toast.error(data.error || "Failed to log vote.");
      }
    } catch (err) {
      console.error("Voting error:", err);
    } finally {
      setVotingIds(prev => {
        const next = { ...prev };
        delete next[reviewId];
        return next;
      });
    }
  };

  // Report handler
  const handleReport = async (reviewId) => {
    const confirmed = await showConfirm(
      "Are you sure you want to report this review for violations?",
      "Report Review"
    );
    if (confirmed) {
      try {
        const res = await fetch(`/api/reviews/${reviewId}/report`, {
          method: "POST"
        });
        if (res.ok) {
          toast.success("Review reported. Our moderators will review it shortly.");
        } else {
          toast.error("Could not report review.");
        }
      } catch (err) {
        console.error(err);
      }
    }
  };

  // Drag and drop mock file handlers
  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  // Uploads each chosen file straight away (one request per file) and keeps the returned address for the review.
  const addFiles = async (fileList) => {
    const chosen = Array.from(fileList || []);
    const room = 3 - media.length;
    if (chosen.length > room) toast.error("You can add up to 3 photos or videos.");
    for (const file of chosen.slice(0, Math.max(0, room))) {
      const key = `${file.name}-${Date.now()}-${Math.random()}`;
      setMedia((prev) => [...prev, { key, name: file.name, uploading: true }]);
      try {
        const body = new FormData();
        body.append("file", file);
        const res = await fetch("/api/reviews/upload", { method: "POST", body });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.url) throw new Error(data.error || "Upload failed. Please try again.");
        setMedia((prev) => prev.map((m) => (m.key === key ? { key, name: file.name, url: data.url, type: data.type } : m)));
      } catch (err) {
        toast.error(`${file.name}: ${err.message}`);
        setMedia((prev) => prev.filter((m) => m.key !== key));
      }
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) addFiles(e.dataTransfer.files);
  };

  const handleFileSelect = (e) => {
    if (e.target.files && e.target.files[0]) addFiles(e.target.files);
    e.target.value = ""; // so the same file can be chosen again after removing it
  };

  const removeMedia = (index) => {
    setMedia((prev) => prev.filter((_, i) => i !== index));
  };

  const toggleExpandReview = (reviewId) => {
    setExpandedReviews(prev => ({ ...prev, [reviewId]: !prev[reviewId] }));
  };

  // Load review data into edit form
  const handleOpenEdit = (review) => {
    setEditingReviewId(review._id);
    setEditFormData({
      rating: review.rating,
      title: review.title || "",
      comment: review.comment || "",
      recommend: review.recommend
    });
    setIsEditOpen(true);
  };

  // Star breakdown math helper
  const totalStarVotes = Object.values(stats.ratingBreakdown || {}).reduce((a, b) => a + b, 0);
  // Photos customers added to the reviews loaded so far, shown together above the list.
  const customerPhotos = reviews.flatMap((r) =>
    (r.media || []).filter((m) => m.type !== "video" && m.url).map((m) => ({ url: m.url, name: r.customerName }))
  );
  const noReviews = !loading && reviews.length === 0 && !(stats.reviewCount > 0);

  return (
    <div className="w-full font-[family-name:var(--font-ui)]">
      {noReviews ? (
        <div className="max-w-xl">
          <p className="pl-display-s text-ink mb-3">No reviews yet</p>
          <p className="text-[15px] leading-[1.7] text-stone mb-8">
            Own this piece? Tell other shoppers how it fits and wears.
          </p>
          <button type="button" onClick={() => setIsFormOpen(true)} className="pl-btn pl-btn-secondary">
            Write a review
          </button>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-12 lg:gap-10">
          {/* Summary */}
          <div className="lg:col-span-4">
            <div className="lg:sticky lg:top-28">
              <div className="flex items-end gap-3 mb-3">
                <span className="font-[family-name:var(--font-display)] text-[64px] leading-[0.9] text-ink tabular-nums">{stats.rating.toFixed(1)}</span>
                <span className="pb-1.5 text-[14px] text-stone">out of 5</span>
              </div>
              <Stars value={stats.rating} className="w-4 h-4" />
              <p className="mt-3 text-[13px] text-stone">
                Based on {stats.reviewCount} {stats.reviewCount === 1 ? "review" : "reviews"}
              </p>

              <dl className="mt-8 space-y-2.5">
                {[5, 4, 3, 2, 1].map((stars) => {
                  const count = stats.ratingBreakdown[stars] || 0;
                  const percent = totalStarVotes > 0 ? (count / totalStarVotes) * 100 : 0;
                  return (
                    <div key={stars} className="flex items-center gap-3 text-[13px] text-stone">
                      <dt className="w-10 shrink-0 tabular-nums">{stars} star</dt>
                      <dd className="flex-1 h-[3px] bg-sand overflow-hidden" aria-label={`${count} reviews`}>
                        <div className="bg-ink h-full transition-[width] duration-700" style={{ width: `${percent}%` }} />
                      </dd>
                      <span className="w-6 text-right tabular-nums" aria-hidden="true">{count}</span>
                    </div>
                  );
                })}
              </dl>

              <button type="button" onClick={() => setIsFormOpen(true)} className="pl-btn pl-btn-secondary pl-btn-block mt-10">
                Write a review
              </button>
            </div>
          </div>

          {/* List */}
          <div className="lg:col-span-8 min-w-0">
            {customerPhotos.length > 0 && (
              <div className="mb-12">
                <p className="pl-eyebrow mb-4">Customer photos</p>
                <ul className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2">
                  {customerPhotos.slice(0, 12).map((p, i) => (
                    <li key={`${p.url}-${i}`} className="aspect-square overflow-hidden bg-bone">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.url} alt={p.name ? `Photo from ${p.name}` : "Customer photo"} className="w-full h-full object-cover" loading="lazy" />
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {reviews.length > 0 && (
              <div className="flex justify-between items-center gap-4 border-b border-line pb-4">
                <span className="text-[13px] text-stone">
                  Showing {reviews.length} of {pagination.total}
                </span>
                <div className="flex items-center gap-2">
                  <span className="pl-eyebrow">Sort</span>
                  <ThemedSelect
                    value={sort}
                    onChange={e => setSort(e.target.value)}
                    className="border-none bg-transparent text-[13px] text-ink focus:ring-0 outline-none p-1 pr-6 cursor-pointer"
                  >
                    <option value="newest">Newest</option>
                    <option value="most_helpful">Most helpful</option>
                    <option value="highest_rated">Highest rated</option>
                    <option value="lowest_rated">Lowest rated</option>
                  </ThemedSelect>
                </div>
              </div>
            )}

            {loading ? (
              <div className="divide-y divide-line" role="status" aria-label="Loading reviews">
                {[...Array(3)].map((_, idx) => (
                  <div key={idx} className="py-8 space-y-3 animate-pulse">
                    <div className="h-3 bg-sand w-24" />
                    <div className="h-4 bg-bone w-1/3" />
                    <div className="h-3 bg-bone w-full" />
                    <div className="h-3 bg-bone w-5/6" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="divide-y divide-line">
                {reviews.map(review => {
                  const isExpanded = expandedReviews[review._id] || false;
                  const needsTruncation = review.comment && review.comment.length > 280;
                  const displayComment = needsTruncation && !isExpanded
                    ? `${review.comment.substring(0, 280)}...`
                    : review.comment;

                  // The server says whether this review belongs to the signed-in visitor (it no longer sends authors' emails).
                  const isOwner = !!session && !!review.isOwner;

                  return (
                    <article key={review._id} className="py-8 md:py-10 grid md:grid-cols-[180px_1fr] gap-4 md:gap-8">
                      <div className="text-[13px]">
                        <h3 className="text-ink font-medium">{review.customerName}</h3>
                        {review.verifiedPurchase && (
                          <p className="mt-1 flex items-center gap-1.5 text-stone">
                            <CheckCircle className="w-3.5 h-3.5" strokeWidth={1.5} aria-hidden="true" /> Verified purchase
                          </p>
                        )}
                        <p className="mt-1 text-stone">
                          {new Date(review.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                        </p>
                      </div>

                      <div className="min-w-0 space-y-4">
                        <div>
                          <Stars value={review.rating} className="w-3.5 h-3.5" />
                          {review.title && (
                            <p className="mt-3 font-[family-name:var(--font-display)] text-[22px] leading-[1.25] text-ink">{review.title}</p>
                          )}
                        </div>

                        {review.comment && (
                          <div className="text-[15px] leading-[1.7] text-ink-soft max-w-[68ch]">
                            <p>{displayComment}</p>
                            {needsTruncation && (
                              <button
                                type="button"
                                onClick={() => toggleExpandReview(review._id)}
                                className="mt-2 inline-flex items-center gap-1 text-[13px] text-ink underline underline-offset-4 decoration-sand hover:decoration-ink"
                              >
                                {isExpanded ? <>Read less <ChevronUp className="w-3.5 h-3.5" /></> : <>Read more <ChevronDown className="w-3.5 h-3.5" /></>}
                              </button>
                            )}
                          </div>
                        )}

                        <p className="text-[13px] text-stone">
                          {review.recommend ? "Recommends this piece" : "Does not recommend this piece"}
                        </p>

                        {/* Photos / video the customer added (shown only after the review was approved) */}
                        {review.media && review.media.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {review.media.map((m, i) => (
                              m.type === "video" ? (
                                <video key={i} src={m.url} controls playsInline preload="metadata" className="w-full max-w-sm bg-ink aspect-video" />
                              ) : (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img key={i} src={m.url} alt="Customer photo" className="h-28 w-28 object-cover bg-bone" />
                              )
                            ))}
                          </div>
                        )}

                        {/* Store reply */}
                        {review.replies && review.replies.length > 0 && (
                          <div className="bg-bone p-5 space-y-2">
                            <p className="pl-eyebrow">Reply from {review.replies[0].staffName || "Pairo"}</p>
                            <p className="text-[14px] leading-[1.7] text-ink-soft">{review.replies[0].comment}</p>
                          </div>
                        )}

                        {/* Helpful, Edit & Report actions */}
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[13px] text-stone">
                          <div className="flex items-center gap-3">
                            <span>Helpful?</span>
                            <button
                              type="button"
                              onClick={() => handleVote(review._id, "helpful")}
                              disabled={votingIds[review._id]}
                              aria-label="Helpful"
                              aria-pressed={votedReviews[review._id] === "helpful"}
                              className={`inline-flex items-center gap-1.5 transition-colors hover:text-ink ${votedReviews[review._id] === "helpful" ? "text-ink" : ""}`}
                            >
                              {votingIds[review._id] && votedReviews[review._id] === "helpful" ? (
                                <Loader className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <ThumbsUp className="w-3.5 h-3.5" strokeWidth={1.5} />
                              )}
                              <span className="tabular-nums">{review.helpfulVotes || 0}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleVote(review._id, "unhelpful")}
                              disabled={votingIds[review._id]}
                              aria-label="Not helpful"
                              aria-pressed={votedReviews[review._id] === "unhelpful"}
                              className={`inline-flex items-center gap-1.5 transition-colors hover:text-ink ${votedReviews[review._id] === "unhelpful" ? "text-ink" : ""}`}
                            >
                              {votingIds[review._id] && votedReviews[review._id] === "unhelpful" ? (
                                <Loader className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <ThumbsDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                              )}
                              <span className="tabular-nums">{review.unhelpfulVotes || 0}</span>
                            </button>
                          </div>

                          <div className="flex items-center gap-4">
                            {/* Customer editing option - only the owning logged-in customer can edit */}
                            {isOwner && (
                              <button type="button" onClick={() => handleOpenEdit(review)} className="inline-flex items-center gap-1.5 hover:text-ink transition-colors">
                                <Edit2 className="w-3.5 h-3.5" strokeWidth={1.5} /> Edit
                              </button>
                            )}
                            <button type="button" onClick={() => handleReport(review._id)} className="inline-flex items-center gap-1.5 hover:text-ink transition-colors">
                              <Flag className="w-3.5 h-3.5" strokeWidth={1.5} /> Report
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* Pagination */}
            {!loading && pagination.totalPages > 1 && (
              <div className="flex justify-between items-center gap-4 pt-8 border-t border-line">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => fetchReviews(pagination.page - 1)}
                  className="pl-btn pl-btn-secondary h-11 px-6"
                >
                  Previous
                </button>
                <span className="text-[13px] text-stone tabular-nums">
                  Page {pagination.page} of {pagination.totalPages}
                </span>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => fetchReviews(pagination.page + 1)}
                  className="pl-btn pl-btn-secondary h-11 px-6"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Review Submission Form Drawer */}
      {isFormOpen && (
        <div className={DRAWER_OVERLAY} role="dialog" aria-modal="true" aria-label="Write a review">
          <div className={DRAWER_PANEL}>
            <div>
              <div className="flex justify-between items-start gap-4 border-b border-line pb-5 mb-8">
                <div>
                  <p className="pl-eyebrow mb-2">Write a review</p>
                  <h3 className="pl-display-s text-ink">{productName}</h3>
                </div>
                <button type="button" onClick={() => setIsFormOpen(false)} className="p-2 -m-2 text-stone hover:text-ink transition-colors" aria-label="Close">
                  <X className="w-5 h-5" strokeWidth={1.5} />
                </button>
              </div>

              <form onSubmit={handleSubmit} id="review-submit-form" className="space-y-6">
                <div>
                  <span className={LABEL}>Your rating</span>
                  <StarPicker value={formData.rating} onChange={(star) => setFormData(prev => ({ ...prev, rating: star }))} />
                </div>

                <div>
                  <label htmlFor="review-name" className={LABEL}>Your name</label>
                  <input
                    id="review-name"
                    required
                    type="text"
                    placeholder="e.g. John Doe"
                    className="pl-input"
                    value={formData.customerName}
                    onChange={e => setFormData(prev => ({ ...prev, customerName: e.target.value }))}
                  />
                </div>

                <div>
                  <label htmlFor="review-email" className={LABEL}>Your email</label>
                  <input
                    id="review-email"
                    required
                    type="email"
                    placeholder="e.g. name@domain.com"
                    className="pl-input"
                    value={formData.email}
                    onChange={e => setFormData(prev => ({ ...prev, email: e.target.value }))}
                  />
                </div>

                <div>
                  <label htmlFor="review-title" className={LABEL}>Title</label>
                  <input
                    id="review-title"
                    type="text"
                    placeholder="Sum it up in a few words"
                    className="pl-input"
                    value={formData.title}
                    onChange={e => setFormData(prev => ({ ...prev, title: e.target.value }))}
                  />
                </div>

                <div>
                  <label htmlFor="review-comment" className={LABEL}>Your review</label>
                  <textarea
                    id="review-comment"
                    rows={5}
                    placeholder="How does it fit, feel and wear?"
                    className="pl-input h-auto py-3 resize-none"
                    value={formData.comment}
                    onChange={e => setFormData(prev => ({ ...prev, comment: e.target.value }))}
                  />
                </div>

                <label htmlFor="recommend" className="flex items-center gap-3 text-[14px] text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    id="recommend"
                    className="w-4 h-4 accent-[var(--color-ink)] cursor-pointer"
                    checked={formData.recommend}
                    onChange={e => setFormData(prev => ({ ...prev, recommend: e.target.checked }))}
                  />
                  I recommend this piece
                </label>

                {/* Photo / video upload: the review is only shown on the site once our team has approved it */}
                <div>
                  <span className={LABEL}>Photos or a video (optional)</span>
                  <div
                    onDragEnter={handleDrag}
                    onDragOver={handleDrag}
                    onDragLeave={handleDrag}
                    onDrop={handleDrop}
                    className={`border border-dashed p-6 transition-colors flex flex-col items-center justify-center gap-2 cursor-pointer text-center ${
                      dragActive ? "border-ink bg-bone" : "border-line hover:border-ink"
                    }`}
                    onClick={() => document.getElementById("fileUploadInput").click()}
                  >
                    <UploadCloud className="w-6 h-6 text-stone" strokeWidth={1.25} />
                    <span className="text-[14px] text-ink">Drop files here, or click to choose</span>
                    <span className="text-[12px] text-stone">Video: MP4, MOV or WebM up to 20 MB · Photos: JPG, PNG or WebP up to 5 MB · up to 3 files. Your review appears after our team approves it.</span>
                    <input
                      id="fileUploadInput"
                      type="file"
                      multiple
                      accept="video/mp4,video/quicktime,video/webm,image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={handleFileSelect}
                    />
                  </div>

                  {media.length > 0 && (
                    <div className="grid grid-cols-3 gap-2 pt-3">
                      {media.map((file, idx) => (
                        <div key={file.key || idx} className="relative aspect-square overflow-hidden bg-bone">
                          {file.uploading ? (
                            <div className="absolute inset-0 flex items-center justify-center text-[12px] text-stone animate-pulse">
                              Uploading…
                            </div>
                          ) : file.type === "video" ? (
                            <video src={file.url} muted playsInline preload="metadata" className="absolute inset-0 w-full h-full object-cover" />
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={file.url} alt="Your upload" className="absolute inset-0 w-full h-full object-cover" />
                          )}
                          {!file.uploading && (
                            <button
                              type="button"
                              aria-label="Remove this file"
                              onClick={(e) => { e.stopPropagation(); removeMedia(idx); }}
                              className="absolute top-1.5 right-1.5 w-6 h-6 flex items-center justify-center bg-paper text-ink hover:bg-ink hover:text-paper transition-colors"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </form>
            </div>

            <div className="border-t border-line pt-5 mt-10 flex gap-3">
              <button type="button" onClick={() => setIsFormOpen(false)} className="pl-btn pl-btn-secondary px-6">
                Cancel
              </button>
              <button
                type="submit"
                form="review-submit-form"
                disabled={submitting || uploading}
                className="pl-btn pl-btn-primary flex-1"
              >
                {submitting ? "Submitting…" : uploading ? "Uploading…" : "Submit review"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Edit Review Drawer */}
      {isEditOpen && (
        <div className={DRAWER_OVERLAY} role="dialog" aria-modal="true" aria-label="Edit your review">
          <div className={DRAWER_PANEL}>
            <div>
              <div className="flex justify-between items-start gap-4 border-b border-line pb-5 mb-8">
                <div>
                  <p className="pl-eyebrow mb-2">Edit your review</p>
                  <h3 className="pl-display-s text-ink">{productName}</h3>
                </div>
                <button type="button" onClick={() => { setIsEditOpen(false); setEditingReviewId(null); }} className="p-2 -m-2 text-stone hover:text-ink transition-colors" aria-label="Close">
                  <X className="w-5 h-5" strokeWidth={1.5} />
                </button>
              </div>

              <form onSubmit={handleEditSubmit} className="space-y-6">
                <div>
                  <span className={LABEL}>Your rating</span>
                  <StarPicker value={editFormData.rating} onChange={(star) => setEditFormData(prev => ({ ...prev, rating: star }))} />
                </div>

                <div>
                  <label htmlFor="edit-review-title" className={LABEL}>Title</label>
                  <input
                    id="edit-review-title"
                    type="text"
                    placeholder="Sum it up in a few words"
                    className="pl-input"
                    value={editFormData.title}
                    onChange={e => setEditFormData(prev => ({ ...prev, title: e.target.value }))}
                  />
                </div>

                <div>
                  <label htmlFor="edit-review-comment" className={LABEL}>Your review</label>
                  <textarea
                    id="edit-review-comment"
                    rows={5}
                    placeholder="How does it fit, feel and wear?"
                    className="pl-input h-auto py-3 resize-none"
                    value={editFormData.comment}
                    onChange={e => setEditFormData(prev => ({ ...prev, comment: e.target.value }))}
                  />
                </div>

                <label htmlFor="editRecommend" className="flex items-center gap-3 text-[14px] text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    id="editRecommend"
                    className="w-4 h-4 accent-[var(--color-ink)] cursor-pointer"
                    checked={editFormData.recommend}
                    onChange={e => setEditFormData(prev => ({ ...prev, recommend: e.target.checked }))}
                  />
                  I recommend this piece
                </label>
              </form>
            </div>

            <div className="border-t border-line pt-5 mt-10 flex gap-3">
              <button type="button" onClick={() => { setIsEditOpen(false); setEditingReviewId(null); }} className="pl-btn pl-btn-secondary px-6">
                Cancel
              </button>
              <button type="button" onClick={handleEditSubmit} disabled={submitting} className="pl-btn pl-btn-primary flex-1">
                {submitting ? "Saving…" : "Save changes"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
