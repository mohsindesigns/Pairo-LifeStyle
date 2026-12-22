"use client";

// Product page: reviews and customer questions, one section with two quiet tabs. (The long description is rendered by
// the page itself, server-side, in the "About this piece" section.) The "switch-product-tab" window event still opens
// a tab: "Rating & Reviews" (fired by the rating link in the buying panel) or "Questions & Answers".
import { useState, useEffect } from "react";
import dynamic from "next/dynamic";

function Loading({ label }) {
  return (
    <div className="py-20 flex items-center justify-center" role="status">
      <span className="pl-eyebrow animate-pulse">{label}</span>
    </div>
  );
}

const ProductReviews = dynamic(() => import("./ProductReviews"), {
  ssr: false,
  loading: () => <Loading label="Loading reviews" />,
});

const ProductQuestionsAnswers = dynamic(() => import("./ProductQuestionsAnswers"), {
  ssr: false,
  loading: () => <Loading label="Loading questions" />,
});

const TABS = [
  { id: "reviews", label: "Reviews", aliases: ["Rating & Reviews", "Reviews"] },
  { id: "questions", label: "Questions", aliases: ["Questions & Answers", "Questions"] },
];

export default function ClientTabSystem({ product }) {
  const [activeTab, setActiveTab] = useState("reviews");

  useEffect(() => {
    const handleSwitchTab = (e) => {
      const tab = TABS.find((t) => t.id === e.detail || t.aliases.includes(e.detail));
      if (tab) setActiveTab(tab.id);
    };
    window.addEventListener("switch-product-tab", handleSwitchTab);
    return () => window.removeEventListener("switch-product-tab", handleSwitchTab);
  }, []);

  return (
    <section id="product-tabs-section" className="scroll-mt-24 pl-section border-t border-line" aria-label="Reviews and questions">
      <div className="pl-container">
        <div role="tablist" aria-label="Reviews and questions" className="flex gap-8 border-b border-line mb-10 md:mb-14">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`pdp-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`pdp-panel-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`relative -mb-px pb-4 font-[family-name:var(--font-display)] text-[26px] md:text-[32px] leading-none transition-colors duration-300 border-b ${
                  active ? "text-ink border-ink" : "text-stone border-transparent hover:text-ink"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div id={`pdp-panel-${activeTab}`} role="tabpanel" aria-labelledby={`pdp-tab-${activeTab}`}>
          {activeTab === "reviews" && <ProductReviews productId={product._id} productName={product.name} />}
          {activeTab === "questions" && <ProductQuestionsAnswers productId={product._id} productName={product.name} />}
        </div>
      </div>
    </section>
  );
}
