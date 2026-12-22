"use client";

import { useSiteData } from "@/context/SiteContext";
import { getCategoryUrl } from "@/lib/routes";
import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { motion } from "framer-motion";
import { toast } from "react-hot-toast";
import { reportLead } from "@/lib/pinterestTag";
import InlineSignupForm from "@/components/signup-forms/InlineSignupForm";
import SocialIcon from "@/components/common/SocialIcon";
import PaymentMarks from "@/components/common/PaymentMarks";
import { visiblePaymentMarks } from "@/lib/paymentMarks";
import { visibleSocials } from "@/lib/socialLinks";
import logo from "../../assets/pairo.webp";

const hasLiveForm = (siteData, id) => (siteData?._signupForms || []).some((f) => f._id === String(id) && f.kind !== 'announcement');

// Footer: ink ground, a newsletter band, link columns from Settings › General › Footer,
// socials + payment marks, the brand wordmark in faint paper, and a small legal bar.
// Presentation only: the columns, links and newsletter submit are the same data and handler as before.

const UI = "font-[family-name:var(--font-ui)]";
const COL_HEADING = `${UI} text-[11px] font-medium uppercase tracking-[0.18em] text-paper/50`;
const COL_LINK = `${UI} block text-[14px] text-paper/80 transition-colors hover:text-paper`;

// Links saved as absolute URLs to the store's own domain open in place, like any other internal link.
const OWN_ORIGIN = /^https?:\/\/(www\.)?pairolifestyle\.com(?=\/|$)/i;
const internalHref = (href) => {
  const h = String(href || "#").replace(OWN_ORIGIN, "") || "/";
  return h === "/home" || h === "home" || h === "/pages/home" ? "/" : h;
};

// "JOIN THE ELITE LIST" → "Join the elite list"
const sentenceCase = (t) => {
  const s = String(t || "").trim();
  if (!s || s !== s.toUpperCase()) return s;
  const lower = s.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
};

function LinkColumn({ heading, items }) {
  if (!items.length) return null;
  return (
    <motion.div variants={ITEM} className="min-w-0">
      {heading && <p className={COL_HEADING}>{heading}</p>}
      <ul className={`${heading ? "mt-5" : ""} space-y-3`}>
        {items.map((it) => (
          <li key={it.key}>
            <Link href={it.href} className={COL_LINK}>{it.label}</Link>
          </li>
        ))}
      </ul>
    </motion.div>
  );
}

// ── Dynamic column → link list ─────────────────────────────────────────────────
function columnItems(col, siteData) {
  const { _dbCategories, _dbBlogs, _dbPages } = siteData;
  if (col.type === 'collections') {
    return (col.categoryIds || [])
      .map(slug => (_dbCategories || []).find(c => c.slug === slug))
      .filter(Boolean)
      .map(cat => ({ key: cat.slug || cat.name, href: getCategoryUrl(cat), label: cat.name }));
  }
  if (col.type === 'blog_posts') {
    return (col.blogIds || [])
      .map(id => (_dbBlogs || []).find(b => b._id?.toString() === id))
      .filter(Boolean)
      .map(blog => ({ key: blog._id?.toString(), href: `/blog/${blog.slug}`, label: blog.title }));
  }
  if (col.type === 'pages') {
    return (col.pageIds || [])
      .map(id => (_dbPages || []).find(p => p._id?.toString() === id))
      .filter(Boolean)
      .map(page => ({ key: page._id?.toString(), href: page.slug ? `/${page.slug}` : '#', label: page.title || page.slug }));
  }
  return (col.customLinks || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0))
    .map(link => ({ key: link.id || link.label, href: internalHref(link.url), label: link.label }));
}

const CONTAINER = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.08, delayChildren: 0.05 } }
};
const ITEM = {
  hidden: { y: 16, opacity: 0 },
  visible: { y: 0, opacity: 1, transition: { duration: 0.7, ease: [0.22, 1, 0.36, 1] } }
};
const LETTER = {
  hidden: { opacity: 0, y: 40 },
  visible: i => ({ opacity: 1, y: 0, transition: { delay: i * 0.06, duration: 0.9, ease: [0.22, 1, 0.36, 1] } })
};

export default function Footer() {
  const siteData = useSiteData();
  const [email, setEmail] = useState('');
  const [hpField] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!siteData) return null;

  const { footer, categories, footerConfig, socialLinks, brand, _dbCategories, _dbBlogs } = siteData;
  const fc = footerConfig || {};

  // ── Dynamic columns (new system) ──
  const footerColumns = (fc.footerColumns || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  const useDynamicColumns = footerColumns.length > 0;
  const newsletterCol = useDynamicColumns ? footerColumns.find(c => c.type === 'newsletter') : null;
  const showNewsletter = useDynamicColumns ? !!newsletterCol : true;
  // A Footer-type sign-up form picked in Settings > General > Footer (Email Marketing > Sign-up forms).
  // Falls back to the plain email box when none is picked or the form is a draft / deleted.
  const liveFormId = newsletterCol?.formId && hasLiveForm(siteData, newsletterCol.formId) ? newsletterCol.formId : null;

  const newsletterEyebrow = (useDynamicColumns ? newsletterCol?.heading : fc.newsletterHeading) || 'Newsletter';
  const newsletterTitle = sentenceCase(footer?.newsletterTitle) || 'First to know about new pieces and private sales.';
  const newsletterDescription = fc.newsletterDescription || 'New arrivals, restocks and members-only offers. No noise, unsubscribe anytime.';
  const newsletterButton = fc.newsletterButtonText || 'Subscribe';

  // ── Legacy columns ──
  const footerCategories = (() => {
    if (fc.footerCategoryIds?.length > 0 && _dbCategories?.length > 0) {
      return fc.footerCategoryIds.map(slug => _dbCategories.find(c => c.slug === slug)).filter(Boolean);
    }
    return categories?.items || _dbCategories || [];
  })();
  const footerBlogHeading = fc.footerBlogHeading || 'Journal';
  const footerBlogs = (() => {
    if (fc.footerBlogIds?.length > 0 && _dbBlogs?.length > 0) {
      return fc.footerBlogIds.map(id => _dbBlogs.find(b => b._id?.toString() === id)).filter(Boolean);
    }
    return [];
  })();
  const footerCustomLinksHeading = fc.footerCustomLinksHeading || 'Information';
  const footerCustomLinks = (fc.footerCustomLinks || []).sort((a, b) => (a.order || 0) - (b.order || 0));
  const legacyInfoLinks = footer?.sections?.[1]?.links || [];

  const linkColumns = useDynamicColumns
    ? footerColumns.filter(c => c.type !== 'newsletter').map(col => ({ key: col.id || col.heading, heading: col.heading || '', items: columnItems(col, siteData) }))
    : [
      { key: 'collections', heading: 'Collections', items: footerCategories.map(cat => ({ key: cat.slug || cat.name, href: getCategoryUrl(cat), label: cat.name })) },
      { key: 'blogs', heading: footerBlogHeading, items: footerBlogs.map(blog => ({ key: blog._id?.toString(), href: `/blog/${blog.slug}`, label: blog.title })) },
      {
        key: 'info',
        heading: footerCustomLinksHeading,
        items: footerCustomLinks.length > 0
          ? footerCustomLinks.map(link => ({ key: link.id || link.label, href: internalHref(link.url), label: link.label }))
          : legacyInfoLinks.map(link => ({ key: link.name, href: internalHref(link.href), label: link.name })),
      },
    ];
  const visibleColumns = linkColumns.filter(c => c.items.length > 0);
  const colsClass = { 1: 'sm:grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-4' }[Math.min(visibleColumns.length, 4)] || 'sm:grid-cols-3';

  // ── Social Links ──
  const socials = visibleSocials(socialLinks, brand?.whatsappUrl);

  // ── Payment logos + SSL badge ──
  const paymentMarks = visiblePaymentMarks(fc, siteData.commerce?.paymentMethods);
  const showSecureBadge = fc.showSecureBadge !== false;

  // ── Brand & Bottom Links section ──
  const rawBrandName = brand?.footerBrandName || 'PAiRO';
  const footerBrandName = rawBrandName.replace(/./g, char => char.toLowerCase() === 'i' ? 'i' : char.toUpperCase());
  const rawCopyright = brand?.copyrightText || fc?.copyrightText || 'PAiRO — ALL RIGHTS RESERVED © 2026.';
  const copyrightText = rawCopyright.replace(/pairo/gi, 'PAiRO');

  const privacyLabel = fc?.privacyLabel || 'Privacy';
  const privacyUrl = fc?.privacyUrl || (fc?.privacyPageSlug
    ? `/${fc.privacyPageSlug.replace(/^\/?pages\//, '').replace(/^\//, '')}`
    : (brand?.privacyUrl || ''));
  const showPrivacy = fc?.showPrivacyLink !== false && (!!privacyUrl && privacyUrl !== '#');

  const termsLabel = fc?.termsLabel || 'Terms';
  const termsUrl = fc?.termsUrl || (fc?.termsPageSlug
    ? `/${fc.termsPageSlug.replace(/^\/?pages\//, '').replace(/^\//, '')}`
    : (brand?.termsUrl || ''));
  const showTerms = fc?.showTermsLink !== false && (!!termsUrl && termsUrl !== '#');

  const sitemapLabel = fc?.sitemapLabel || 'Sitemap';
  const sitemapUrl = fc?.sitemapUrl || '/sitemap';
  const showSitemap = fc?.showSitemapLink !== false;

  // ── Footer Logo ──
  const footerLogoUrl = fc?.logoUrl || brand?.logoUrl || brand?.logo || null;

  const handleNewsletterSubmit = async (e) => {
    e.preventDefault();
    if (!email) return;
    if (hpField) {
      toast.success("You're on the list!");
      setEmail('');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/newsletter/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, hp_field: hpField, sourcePage: 'Footer' })
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || "You're on the list!");
        reportLead({ email });
        setEmail('');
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
    <footer className="relative z-10 overflow-hidden bg-ink text-paper">
      <div className="pl-container relative z-20">
        {/* ── Newsletter ── */}
        {showNewsletter && (
          <motion.div
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.3 }}
            variants={CONTAINER}
            className="grid gap-10 border-b border-paper/15 py-16 md:py-24 lg:grid-cols-12 lg:items-end"
          >
            <motion.div variants={ITEM} className="lg:col-span-6">
              <p className={`${UI} text-[11px] font-medium uppercase tracking-[0.18em] text-paper/50`}>{newsletterEyebrow}</p>
              <h2 className="pl-display-m mt-4 max-w-[18ch] text-paper">{newsletterTitle}</h2>
              <p className={`${UI} mt-4 max-w-[46ch] text-[15px] leading-relaxed text-paper/60`}>{newsletterDescription}</p>
            </motion.div>
            <motion.div variants={ITEM} className="lg:col-span-5 lg:col-start-8">
              {liveFormId ? (
                <InlineSignupForm formId={liveFormId} placement="footer" className="w-full" />
              ) : (
                <form onSubmit={handleNewsletterSubmit} className="flex flex-col gap-2 sm:flex-row">
                  <label htmlFor="footer-newsletter-email" className="sr-only">Email address</label>
                  <input
                    id="footer-newsletter-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="Email address"
                    disabled={submitting}
                    className="pl-input flex-1 border-paper/25 text-paper placeholder:text-paper/40 focus:border-paper disabled:opacity-50"
                  />
                  <button type="submit" disabled={submitting} className="pl-btn pl-btn-light shrink-0 disabled:opacity-50">
                    {submitting ? 'Joining…' : newsletterButton}
                  </button>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}

        {/* ── Brand + link columns ── */}
        <motion.div
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.2 }}
          variants={CONTAINER}
          className="grid gap-12 py-16 lg:grid-cols-12"
        >
          <motion.div variants={ITEM} className="lg:col-span-4">
            <Link href="/" className="inline-block" aria-label={brand?.name || "Pairo home"}>
              {footerLogoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={footerLogoUrl} alt={brand?.name || "Pairo Logo"} className="h-9 w-auto max-h-9 object-contain" />
              ) : (
                <Image src={logo} alt={brand?.name || "Pairo Logo"} width={110} height={40} className="h-9 w-auto object-contain" />
              )}
            </Link>
            <p className={`${UI} mt-6 max-w-[34ch] text-[14px] leading-relaxed text-paper/60`}>
              {brand?.tagline || "Leather jackets and outerwear, made to last."}
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-2">
              {socials.map((s) => (
                <a
                  key={s.platform}
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={s.label}
                  className="flex h-10 w-10 items-center justify-center border border-paper/20 text-paper/70 transition-colors hover:border-paper hover:text-paper"
                >
                  <SocialIcon platform={s.platform} className="h-4 w-4" />
                </a>
              ))}
            </div>
          </motion.div>

          {visibleColumns.length > 0 && (
            <div className={`grid grid-cols-2 gap-x-8 gap-y-12 ${colsClass} lg:col-span-8`}>
              {visibleColumns.map(c => <LinkColumn key={c.key} heading={c.heading} items={c.items} />)}
            </div>
          )}
        </motion.div>
      </div>

      {/* ── Wordmark ── */}
      <div className="pointer-events-none select-none overflow-hidden" aria-hidden="true">
        <div className="flex justify-center font-[family-name:var(--font-display)] text-[26vw] leading-[0.78] tracking-[-0.03em] text-paper/[0.07]">
          {footerBrandName.split("").map((letter, i) => (
            <motion.span key={i} custom={i} initial="hidden" whileInView="visible" viewport={{ once: true, amount: 0.1 }} variants={LETTER} className="inline-block">{letter}</motion.span>
          ))}
        </div>
      </div>

      {/* ── Bottom bar ── */}
      <div className="relative z-20 border-t border-paper/15">
        <div className={`pl-container flex flex-col items-center gap-5 py-6 text-center text-[12px] text-paper/50 xl:grid xl:grid-cols-[1fr_auto_1fr] xl:text-left ${UI}`}>
          <p>
            <span>{copyrightText}</span>
            <span className="mx-2 text-paper/25">·</span>
            Designed by <a href="https://mohsindesigns.com/" target="_blank" rel="noopener noreferrer" className="underline decoration-paper/25 underline-offset-4 transition-colors hover:text-paper">Mohsin Designs</a>
          </p>
          <div className="flex flex-wrap items-center justify-center gap-6">
            {showPrivacy && <Link href={privacyUrl} className="transition-colors hover:text-paper">{privacyLabel}</Link>}
            {showTerms && <Link href={termsUrl} className="transition-colors hover:text-paper">{termsLabel}</Link>}
            {showSitemap && <Link href={sitemapUrl} className="transition-colors hover:text-paper">{sitemapLabel}</Link>}
          </div>
          <PaymentMarks marks={paymentMarks} secure={showSecureBadge} className="xl:justify-self-end" />
        </div>
      </div>
    </footer>
  );
}
