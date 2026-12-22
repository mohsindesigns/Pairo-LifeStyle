// 404: a calm serif line and the few places worth going next.
import Link from "next/link";
import { ArrowRight } from "lucide-react";

const LINKS = [
  { href: "/shop", label: "Shop all jackets" },
  { href: "/custom-jacket", label: "Design a custom jacket" },
  { href: "/size-chart", label: "Size guide" },
  { href: "/contact", label: "Contact us" },
];

export default function NotFound() {
  return (
    <main className="bg-paper">
      <div className="pl-container grid min-h-[70vh] items-center gap-14 py-20 md:grid-cols-12 md:py-28">
        <div className="md:col-span-7">
          <p className="pl-eyebrow mb-6">Error 404</p>
          <h1 className="pl-display-xl max-w-[14ch] text-ink">This page has gone missing.</h1>
          <p className="mt-7 max-w-[46ch] font-[family-name:var(--font-ui)] text-[16px] leading-relaxed text-ink-soft md:text-[17px]">
            The link may be old, or the page may have moved. Everything else is right where you left it.
          </p>
          <div className="mt-10 flex flex-wrap gap-3">
            <Link href="/" className="pl-btn pl-btn-primary">Back to home</Link>
            <Link href="/shop" className="pl-btn pl-btn-secondary">Shop the collection</Link>
          </div>
        </div>
        <nav aria-label="Popular pages" className="md:col-span-5">
          <p className="pl-eyebrow mb-4">You might be looking for</p>
          <ul className="border-t border-line">
            {LINKS.map((l) => (
              <li key={l.href} className="border-b border-line">
                <Link href={l.href} className="group flex items-center justify-between py-5 font-[family-name:var(--font-display)] text-[24px] leading-tight text-ink">
                  {l.label}
                  <ArrowRight className="h-5 w-5 text-stone transition-transform duration-300 group-hover:translate-x-1 group-hover:text-ink" strokeWidth={1.5} />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </main>
  );
}
