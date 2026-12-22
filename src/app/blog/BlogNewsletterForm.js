"use client";

import { useState } from "react";
import { toast } from "react-hot-toast";
import { reportLead } from "@/lib/pinterestTag";

export default function BlogNewsletterForm({ dark = false }) {
  const [email, setEmail] = useState("");
  const [hpField, setHpField] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubscribe = async (e) => {
    e.preventDefault();
    if (!email) return;

    if (hpField) {
      toast.success("You're on the list!");
      setEmail("");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/newsletter/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          email, 
          hp_field: hpField,
          sourcePage: "/blog"
        })
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || "You're on the list!");
        reportLead({ email });
        setEmail("");
      } else {
        toast.error(data.error || "Something went wrong.");
      }
    } catch {
      toast.error("Failed to subscribe. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubscribe} className="flex w-full max-w-lg flex-col gap-3 sm:flex-row">
      <label htmlFor="blog-newsletter-email" className="sr-only">Email address</label>
      <input
        id="blog-newsletter-email"
        type="email"
        required
        autoComplete="email"
        placeholder="Your email address"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        disabled={submitting}
        className={`pl-input flex-1 disabled:opacity-50 ${dark ? "!border-paper/25 !bg-transparent !text-paper placeholder:!text-paper/50 focus:!border-paper" : ""}`}
      />
      <input
        type="text"
        className="hidden"
        value={hpField}
        onChange={(e) => setHpField(e.target.value)}
        tabIndex="-1"
        autoComplete="off"
      />
      <button type="submit" disabled={submitting} className={`pl-btn ${dark ? "pl-btn-light" : "pl-btn-primary"}`}>
        {submitting ? "Joining…" : "Subscribe"}
      </button>
    </form>
  );
}
