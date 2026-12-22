"use client";

import { useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { ArrowRight } from "lucide-react";
import wordmark from "@/assets/pairo-wordmark.png";
import { Reveal } from "./parts";

const COLS = [
  ["Shop", [["Men", "/collections/men"], ["Women", "/collections/women"], ["New arrivals", "/shop"], ["Custom jacket", "/custom-jacket"]]],
  ["Help", [["Track your order", "/track-order"], ["Size guide", "/size-chart"], ["Contact us", "/contact"]]],
  ["About", [["Our story", "/about"], ["Journal", "/blog"]]],
];

export function Newsletter() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!email) return;
    setBusy(true);
    try {
      const res = await fetch("/api/newsletter/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, hp_field: "", sourcePage: "/" }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success(data.message || "You're on the list!");
        setEmail("");
      } else toast.error(data.error || "Something went wrong.");
    } catch {
      toast.error("Failed to subscribe. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex max-w-[460px] items-center rounded-[var(--st-r-btn)] border border-[var(--st-line)] bg-white p-1.5 pl-5 focus-within:border-[var(--st-ink)]">
      <label htmlFor="st-news" className="sr-only">Email address</label>
      <input id="st-news" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Your email address" className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[#9a9a9a]" />
      <button type="submit" disabled={busy} className="st-btn st-btn--dark !h-11 !px-5 disabled:opacity-60">
        {busy ? "Joining…" : <>Join <ArrowRight className="h-4 w-4" /></>}
      </button>
    </form>
  );
}

export default function StoreFooter({ panel = false }) {
  return (
    <footer className={panel ? "st-panel mb-[var(--st-gap)]" : "bg-[var(--st-surface)]"}>
      <div className="st-wrap grid gap-12 py-16 md:grid-cols-[1.4fr_repeat(3,1fr)] md:py-20">
        <Reveal>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={wordmark.src} alt="Pairo" className="mb-8 h-6 w-auto" />
          <h2 className="text-[24px] font-semibold leading-[1.15] tracking-[-0.03em] md:text-[28px]">New drops and offers, first.</h2>
          <p className="mb-6 mt-3 max-w-[380px] text-[15px] text-[var(--st-mute)]">Join the list for new styles, restocks and members-only sales. Unsubscribe any time.</p>
          <Newsletter />
        </Reveal>
        {COLS.map(([h, links]) => (
          <div key={h}>
            <p className="st-eyebrow mb-4 text-[14px] font-semibold">{h}</p>
            <ul className="space-y-3 text-[14px] text-[var(--st-mute)]">
              {links.map(([l, href]) => (
                <li key={href}><Link href={href} className="transition-colors hover:text-[var(--st-ink)]">{l}</Link></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="st-wrap flex flex-col items-start justify-between gap-4 border-t border-[var(--st-line)] py-8 text-[13px] text-[var(--st-mute)] md:flex-row md:items-center">
        <span>© {new Date().getFullYear()} Pairo Lifestyle. All rights reserved.</span>
        <span className="flex gap-6">
          <Link href="/contact" className="hover:text-[var(--st-ink)]">Contact</Link>
          <Link href="/track-order" className="hover:text-[var(--st-ink)]">Track order</Link>
        </span>
      </div>
    </footer>
  );
}
