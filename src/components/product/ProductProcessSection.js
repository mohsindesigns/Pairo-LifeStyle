"use client";

// Product page craft band (revamp): how the piece is made, from the admin's Product process settings. Bone band,
// numbered steps with square photos, four across on desktop and a sideways rail on phones.
import { useEffect, useState } from "react";

export default function ProductProcessSection() {
  const [process, setProcess] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadProcess() {
      try {
        const res = await fetch("/api/product-process");
        if (res.ok) {
          const data = await res.json();
          if (data && data.steps && data.steps.length > 0) {
            setProcess(data);
          }
        }
      } catch (err) {
        console.error("Error loading process section:", err);
      } finally {
        setLoading(false);
      }
    }
    loadProcess();
  }, []);

  if (loading || !process) return null;

  // "Why Buy From Us ?" → "Why Buy From Us?"
  const title = String(process.title || "").replace(/\s+([?!:])/g, "$1");

  return (
    <section className="pl-section bg-bone" aria-labelledby="pdp-process-title">
      <div className="pl-container">
        <div className="max-w-3xl mb-10 md:mb-14">
          {process.subtitle && <p className="pl-eyebrow mb-4">{process.subtitle}</p>}
          {title && <h2 id="pdp-process-title" className="pl-display-m text-ink">{title}</h2>}
        </div>

        <div className="-mx-5 px-5 md:mx-0 md:px-0 overflow-x-auto md:overflow-visible snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <ol className="grid grid-flow-col auto-cols-[80%] sm:auto-cols-[46%] md:grid-flow-row md:auto-cols-auto md:grid-cols-2 lg:grid-cols-4 gap-x-4 md:gap-x-8 gap-y-14">
            {process.steps.map((step, idx) => (
              <li key={step.id || idx} className="snap-start min-w-0">
                {step.image && (
                  <div className="aspect-square overflow-hidden bg-sand mb-6">
                    <img src={step.image} alt={step.heading || ""} className="w-full h-full object-cover" loading="lazy" />
                  </div>
                )}
                <p className="font-[family-name:var(--font-ui)] text-[12px] tracking-[0.14em] text-stone mb-3 tabular-nums">
                  {String(idx + 1).padStart(2, "0")}
                  {step.subheading && <span className="ml-3 uppercase">{step.subheading}</span>}
                </p>
                {step.heading && <h3 className="pl-display-s text-ink mb-3">{step.heading}</h3>}
                {step.description && (
                  <p className="font-[family-name:var(--font-ui)] text-[14px] leading-[1.7] text-ink-soft">{step.description}</p>
                )}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
