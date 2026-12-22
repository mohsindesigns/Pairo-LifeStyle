"use client";

import React, { useState, useEffect, useRef } from "react";
import { Plus, Minus, X, Loader } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "react-hot-toast";
import TurnstileWidget from "@/components/common/TurnstileWidget";

export default function ProductQuestionsAnswers({ productId, productName }) {
  const [questions, setQuestions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [openIndex, setOpenIndex] = useState(0);
  const [pagination, setPagination] = useState({ page: 1, limit: 5, total: 0, totalPages: 1 });
  
  // Submit Question Drawer State
  const [modalOpen, setModalOpen] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [questionText, setQuestionText] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const turnstileRef = useRef(null);
  const [submitting, setSubmitting] = useState(false);

  const fetchQuestions = async (pageNumber = 1) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/products/${productId}/questions?page=${pageNumber}&limit=5`);
      if (!res.ok) throw new Error("Failed to fetch questions");
      const data = await res.json();
      setQuestions(data.questions || []);
      setPagination(data.pagination || { page: 1, limit: 5, total: 0, totalPages: 1 });
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the questions (shows the loading state first)
    fetchQuestions(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the product changes
  }, [productId]);

  const handleAskQuestion = async (e) => {
    e.preventDefault();
    if (!customerName.trim() || !customerEmail.trim() || !questionText.trim()) {
      toast.error("Please fill in all required fields.");
      return;
    }

    if (!turnstileToken) {
      toast.error("Please complete the security check.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/products/${productId}/questions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim(),
          question: questionText.trim(),
          turnstileToken
        })
      });
      const data = await res.json();
      if (!res.ok) {
        turnstileRef.current?.reset();
        setTurnstileToken("");
        throw new Error(data.error || "Failed to submit question");
      }

      toast.success("Thank you! Your question has been submitted for review.");
      setModalOpen(false);
      setCustomerName("");
      setCustomerEmail("");
      setQuestionText("");
      setTurnstileToken("");
      fetchQuestions(1);
    } catch (err) {
      console.error(err);
      toast.error(err.message || "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full font-[family-name:var(--font-ui)] grid lg:grid-cols-12 gap-10">
      <div className="lg:col-span-4">
        <p className="text-[15px] leading-[1.7] text-stone max-w-sm mb-6">
          Ask our team about materials, sizing or a custom request. Answers appear here once published.
        </p>
        <button type="button" onClick={() => setModalOpen(true)} className="pl-btn pl-btn-secondary">
          Ask a question
        </button>
      </div>

      <div className="lg:col-span-8 min-w-0">
        {loading ? (
          <div className="border-t border-line" role="status" aria-label="Loading questions">
            {[...Array(3)].map((_, idx) => (
              <div key={idx} className="py-6 border-b border-line animate-pulse">
                <div className="h-4 bg-bone w-2/3" />
              </div>
            ))}
          </div>
        ) : questions.length === 0 ? (
          <div className="border-t border-line pt-8">
            <p className="pl-display-s text-ink mb-2">No questions yet</p>
            <p className="text-[15px] leading-[1.7] text-stone">Be the first to ask about this piece.</p>
          </div>
        ) : (
          <div className="border-t border-line">
            {questions.map((q, idx) => {
              const isOpen = openIndex === idx;
              const reply = q.replies?.[0];

              return (
                <div key={q._id} className="border-b border-line">
                  <button
                    type="button"
                    onClick={() => setOpenIndex(isOpen ? -1 : idx)}
                    aria-expanded={isOpen}
                    className="w-full py-5 flex items-center justify-between gap-6 text-left"
                  >
                    <h3 className="text-[15px] leading-[1.5] text-ink">{q.question}</h3>
                    {isOpen ? <Minus className="w-4 h-4 shrink-0 text-ink" strokeWidth={1.5} /> : <Plus className="w-4 h-4 shrink-0 text-ink" strokeWidth={1.5} />}
                  </button>

                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                        className="overflow-hidden"
                      >
                        <p className="pb-6 text-[15px] leading-[1.7] text-ink-soft max-w-[68ch]">
                          {reply ? reply.answer : <span className="text-stone">Our team is preparing an answer.</span>}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}

            {pagination.totalPages > 1 && (
              <div className="flex justify-between items-center gap-4 pt-8">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => fetchQuestions(pagination.page - 1)}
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
                  onClick={() => fetchQuestions(pagination.page + 1)}
                  className="pl-btn pl-btn-secondary h-11 px-6"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Ask Question Drawer */}
      <AnimatePresence>
        {modalOpen && (
          <div className="fixed inset-0 bg-ink/40 z-[200] flex items-stretch justify-end" role="dialog" aria-modal="true" aria-label="Ask a question">
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "tween", duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="w-full max-w-xl bg-paper h-full p-6 md:p-10 flex flex-col justify-between overflow-y-auto"
            >
              <div>
                <div className="flex justify-between items-start gap-4 border-b border-line pb-5 mb-8">
                  <div>
                    <p className="pl-eyebrow mb-2">Ask a question</p>
                    <h3 className="pl-display-s text-ink">{productName}</h3>
                  </div>
                  <button type="button" onClick={() => setModalOpen(false)} className="p-2 -m-2 text-stone hover:text-ink transition-colors" aria-label="Close">
                    <X className="w-5 h-5" strokeWidth={1.5} />
                  </button>
                </div>

                <form onSubmit={handleAskQuestion} className="space-y-6">
                  <div>
                    <label htmlFor="qa-name" className="pl-eyebrow block mb-2">Your name</label>
                    <input
                      id="qa-name"
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="e.g. John Doe"
                      className="pl-input"
                    />
                  </div>

                  <div>
                    <label htmlFor="qa-email" className="pl-eyebrow block mb-2">Your email</label>
                    <input
                      id="qa-email"
                      type="email"
                      required
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="e.g. name@domain.com"
                      className="pl-input"
                    />
                  </div>

                  <div>
                    <label htmlFor="qa-question" className="pl-eyebrow block mb-2">Your question</label>
                    <textarea
                      id="qa-question"
                      required
                      rows={5}
                      value={questionText}
                      onChange={(e) => setQuestionText(e.target.value)}
                      placeholder="Materials, fit, or a custom request…"
                      className="pl-input h-auto py-3 resize-none"
                    />
                  </div>

                  <TurnstileWidget
                    ref={turnstileRef}
                    onVerify={(token) => setTurnstileToken(token)}
                    onExpire={() => setTurnstileToken("")}
                  />
                </form>
              </div>

              <div className="border-t border-line pt-5 mt-10 flex gap-3">
                <button type="button" onClick={() => setModalOpen(false)} className="pl-btn pl-btn-secondary px-6">
                  Cancel
                </button>
                <button type="button" onClick={handleAskQuestion} disabled={submitting} className="pl-btn pl-btn-primary flex-1">
                  {submitting ? (
                    <>
                      <Loader className="w-3.5 h-3.5 animate-spin" /> Sending…
                    </>
                  ) : (
                    "Send question"
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
