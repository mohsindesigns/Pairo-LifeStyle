"use client";

import { useSiteData } from "@/context/SiteContext";
import { getCategoryUrl } from "@/lib/routes";
import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight } from "lucide-react";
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

// ── Dynamic Column Renderer ────────────────────────────────────────────────────
function FooterColumn({ col, siteData, handleNewsletterSubmit, email, setEmail, submitting, itemVariants }) {
  const { _dbCategories, _dbBlogs, _dbPages } = siteData;

  const heading = col.heading || '';

  // ── Newsletter ──
  if (col.type === 'newsletter') {
    // A Footer-type sign-up form picked in Settings > General > Footer (Email Marketing > Sign-up forms).
    // Falls back to the plain email box below when none is picked or the form is a draft / deleted.
    if (col.formId) {
      if (hasLiveForm(siteData, col.formId)) {
        return (
          <motion.div variants={itemVariants} className="space-y-6">
            {heading && <p className="text-[13px] font-bold text-white/90 uppercase tracking-[0.2em]">{heading}</p>}
            <InlineSignupForm formId={col.formId} placement="footer" className="max-w-sm" />
          </motion.div>
        );
      }
    }
    return (
      <motion.div variants={itemVariants} className="space-y-6">
        <p className="text-[13px] font-bold text-white/90 uppercase tracking-[0.2em]">{heading}</p>
        <form onSubmit={handleNewsletterSubmit} className="relative group max-w-sm">
          <input
            type="email"
            required
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="JOIN THE LIST"
            disabled={submitting}
            className="w-full bg-transparent border-b border-white/20 py-3 px-0 text-[12px] font-bold tracking-[0.15em] focus:outline-none focus:border-white transition-colors uppercase disabled:opacity-50"
          />
          <button type="submit" disabled={submitting} className="absolute right-0 top-1/2 -translate-y-1/2 text-white/40 group-hover:text-white transition-colors disabled:opacity-50">
            <ArrowUpRight className="w-4 h-4" />
          </button>
        </form>
      </motion.div>
    );
  }

  // ── Collections ──
  if (col.type === 'collections') {
    const cats = (col.categoryIds || [])
      .map(slug => (_dbCategories || []).find(c => c.slug === slug))
      .filter(Boolean);
    return (
      <motion.div variants={itemVariants} className="space-y-6">
        <p className="text-[13px] font-bold text-white/90 uppercase tracking-[0.2em]">{heading}</p>
        <ul className="space-y-3">
          {cats.map(cat => (
            <li key={cat.slug || cat.name}>
              <Link href={getCategoryUrl(cat)} className="text-white/80 hover:text-white font-bold text-[12px] uppercase tracking-wider transition-colors block">
                {cat.name}
              </Link>
            </li>
          ))}
        </ul>
      </motion.div>
    );
  }

  // ── Blog Posts ──
  if (col.type === 'blog_posts') {
    const blogs = (col.blogIds || [])
      .map(id => (_dbBlogs || []).find(b => b._id?.toString() === id))
      .filter(Boolean);
    return (
      <motion.div variants={itemVariants} className="space-y-6">
        <p className="text-[13px] font-bold text-white/90 uppercase tracking-[0.2em]">{heading}</p>
        <ul className="space-y-3">
          {blogs.map(blog => (
            <li key={blog._id?.toString()}>
              <Link href={`/blog/${blog.slug}`} className="text-white/80 hover:text-white font-bold text-[12px] uppercase tracking-wider transition-colors block">
                {blog.title}
              </Link>
            </li>
          ))}
        </ul>
      </motion.div>
    );
  }

  // ── Pages ──
  if (col.type === 'pages') {
    const pages = (col.pageIds || [])
      .map(id => (_dbPages || []).find(p => p._id?.toString() === id))
      .filter(Boolean);
    return (
      <motion.div variants={itemVariants} className="space-y-6">
        <p className="text-[13px] font-bold text-white/90 uppercase tracking-[0.2em]">{heading}</p>
        <ul className="space-y-3">
          {pages.map(page => {
            const href = page.slug ? `/${page.slug}` : '#';
            return (
              <li key={page._id?.toString()}>
                <Link href={href} className="text-white/80 hover:text-white font-bold text-[12px] uppercase tracking-wider transition-colors block">
                  {page.title || page.slug}
                </Link>
              </li>
            );
          })}
        </ul>
      </motion.div>
    );
  }

  // ── Custom Links (default) ──
  const links = (col.customLinks || []).sort((a, b) => (a.order || 0) - (b.order || 0));
  return (
    <motion.div variants={itemVariants} className="space-y-6">
      <p className="text-[13px] font-bold text-white/90 uppercase tracking-[0.2em]">{heading}</p>
      <ul className="space-y-3">
        {links.map(link => {
          const href = link.url || '#';
          const resolved = href === '/home' || href === 'home' ? '/' : href;
          return (
            <li key={link.id || link.label}>
              <Link href={resolved} className="text-white/80 hover:text-white font-bold text-[12px] uppercase tracking-wider transition-colors block">
                {link.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </motion.div>
  );
}

export default function Footer() {
  const siteData = useSiteData();
  const [email, setEmail] = useState('');
  const [hpField, setHpField] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!siteData) return null;

  const { footer, categories, footerConfig, socialLinks, brand, _dbCategories, _dbBlogs } = siteData;
  const fc = footerConfig || {};

  // ── Dynamic columns (new system) ──
  const footerColumns = (fc.footerColumns || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  const useDynamicColumns = footerColumns.length > 0;

  // ── Legacy: Column 1 - Newsletter ──
  const newsletterHeading = fc.newsletterHeading || 'Elite List';
  const newsletterPlaceholder = fc.newsletterPlaceholder || 'JOIN THE LIST';

  // ── Legacy: Column 2 - Categories ──
  const footerCategories = (() => {
    if (fc.footerCategoryIds?.length > 0 && _dbCategories?.length > 0) {
      return fc.footerCategoryIds.map(slug => _dbCategories.find(c => c.slug === slug)).filter(Boolean);
    }
    return categories?.items || _dbCategories || [];
  })();

  // ── Legacy: Column 3 - Blog Posts ──
  const footerBlogHeading = fc.footerBlogHeading || 'Journal';
  const footerBlogs = (() => {
    if (fc.footerBlogIds?.length > 0 && _dbBlogs?.length > 0) {
      return fc.footerBlogIds.map(id => _dbBlogs.find(b => b._id?.toString() === id)).filter(Boolean);
    }
    return [];
  })();

  // ── Legacy: Column 4 - Custom Links ──
  const footerCustomLinksHeading = fc.footerCustomLinksHeading || 'Information';
  const footerCustomLinks = (fc.footerCustomLinks || []).sort((a, b) => (a.order || 0) - (b.order || 0));
  const legacyInfoLinks = footer?.sections?.[1]?.links || [];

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

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.1, delayChildren: 0.1 } }
  };

  const itemVariants = {
    hidden: { y: 20, opacity: 0 },
    visible: { y: 0, opacity: 1, transition: { duration: 0.6, ease: [0.215, 0.61, 0.355, 1] } }
  };

  const letterVariants = {
    hidden: { opacity: 0, y: 40 },
    visible: i => ({
      opacity: 1, y: 0, transition: { delay: i * 0.08, duration: 0.8, ease: [0.215, 0.61, 0.355, 1] }
    })
  };

  // Grid class based on column count
  const gridColsClass = useDynamicColumns
    ? {
      1: 'grid-cols-1',
      2: 'grid-cols-1 sm:grid-cols-2',
      3: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
      4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
      5: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-5',
      6: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-6',
    }[Math.min(footerColumns.length, 6)] || 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
    : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4';

  return (
    <footer className="bg-black text-white pt-16 md:pt-24 pb-12 overflow-hidden relative z-10 border-t border-white/10">
      <div className="container mx-auto px-2 sm:px-4 md:px-8 relative z-20">
        <motion.div initial="hidden" whileInView="visible" viewport={{ once: false }} variants={containerVariants} className="flex flex-col md:flex-row justify-between items-start md:items-center gap-10 pb-12 border-b border-white/10">
          <motion.div variants={itemVariants}>
            <Link href="/" className="flex-shrink-0 block">
              {footerLogoUrl ? (
                <img
                  src={footerLogoUrl}
                  alt={brand?.name || "Pairo Logo"}
                  className="object-contain h-10 w-auto max-h-10"
                />
              ) : (
                <Image
                  src={logo}
                  alt={brand?.name || "Pairo Logo"}
                  width={110}
                  height={40}
                  className="object-contain h-10 w-auto"
                />
              )}
            </Link>
          </motion.div>
          <motion.div variants={itemVariants} className="flex flex-wrap items-center gap-x-8 gap-y-5">
            {socials.map((s) => (
              <a key={s.platform} href={s.href} target="_blank" rel="noopener noreferrer" aria-label={s.label} className="text-white/60 hover:text-white transition-colors">
                <SocialIcon platform={s.platform} className="w-5 h-5" />
              </a>
            ))}
          </motion.div>
        </motion.div>

        {/* ── Columns ── */}
        <motion.div
          initial="hidden"
          whileInView="visible"
          viewport={{ once: false }}
          variants={containerVariants}
          className={`grid ${gridColsClass} gap-12 py-16`}
        >
          {useDynamicColumns ? (
            // ── NEW: Dynamic columns ──
            footerColumns.map((col, idx) => (
              <FooterColumn
                key={col.id || idx}
                col={col}
                siteData={siteData}
                handleNewsletterSubmit={handleNewsletterSubmit}
                email={email}
                setEmail={setEmail}
                submitting={submitting}
                itemVariants={itemVariants}
              />
            ))
          ) : (
            // ── LEGACY: Hardcoded 4 columns ──
            <>
              {/* Column 1 — Newsletter */}
              <motion.div variants={itemVariants} className="space-y-6">
                <p className="text-[13px] font-bold text-white/90 uppercase tracking-[0.2em]">{newsletterHeading}</p>
                <form onSubmit={handleNewsletterSubmit} className="relative group max-w-sm">
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder={newsletterPlaceholder}
                    disabled={submitting}
                    className="w-full bg-transparent border-b border-white/20 py-3 px-0 text-[12px] font-bold tracking-[0.15em] focus:outline-none focus:border-white transition-colors uppercase disabled:opacity-50"
                  />
                  <button type="submit" disabled={submitting} className="absolute right-0 top-1/2 -translate-y-1/2 text-white/40 group-hover:text-white transition-colors disabled:opacity-50">
                    <ArrowUpRight className="w-4 h-4" />
                  </button>
                </form>
              </motion.div>

              {/* Column 2 — Product Categories */}
              <motion.div variants={itemVariants} className="space-y-6">
                <p className="text-[13px] font-bold text-white/90 uppercase tracking-[0.2em]">Collections</p>
                <ul className="space-y-3">
                  {footerCategories.map((cat) => (
                    <li key={cat.slug || cat.name}>
                      <Link href={getCategoryUrl(cat)} className="text-white/80 hover:text-white font-bold text-[12px] uppercase tracking-wider transition-colors block">
                        {cat.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </motion.div>

              {/* Column 3 — Blog Posts */}
              {footerBlogs.length > 0 ? (
                <motion.div variants={itemVariants} className="space-y-6">
                  <p className="text-[13px] font-bold text-white/90 uppercase tracking-[0.2em]">{footerBlogHeading}</p>
                  <ul className="space-y-3">
                    {footerBlogs.map((blog) => (
                      <li key={blog._id?.toString()}>
                        <Link href={`/blog/${blog.slug}`} className="text-white/80 hover:text-white font-bold text-[13px] uppercase tracking-wider transition-colors block">
                          {blog.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </motion.div>
              ) : (
                <motion.div variants={itemVariants} className="space-y-6" />
              )}

              {/* Column 4 — Custom Links */}
              <motion.div variants={itemVariants} className="space-y-6">
                <p className="text-[13px] font-bold text-white/90 uppercase tracking-[0.2em]">{footerCustomLinksHeading}</p>
                <ul className="space-y-3">
                  {footerCustomLinks.length > 0 ? (
                    footerCustomLinks.map((link) => {
                      const href = link.url || '#';
                      const resolvedHref = href === '/home' || href === 'home' || href === '/pages/home' ? '/' : href;
                      return (
                        <li key={link.id || link.label}>
                          <Link href={resolvedHref} className="text-white/80 hover:text-white font-bold text-[13px] uppercase tracking-wider transition-colors block">
                            {link.label}
                          </Link>
                        </li>
                      );
                    })
                  ) : (
                    legacyInfoLinks.map((link) => {
                      const href = link.href;
                      const resolvedHref = href === '/home' || href === 'home' || href === '/pages/home' ? '/' : href;
                      return (
                        <li key={link.name}>
                          <Link href={resolvedHref} className="text-white/80 hover:text-white font-bold text-[13px] uppercase tracking-wider transition-colors block">
                            {link.name}
                          </Link>
                        </li>
                      );
                    })
                  )}
                </ul>
              </motion.div>
            </>
          )}
        </motion.div>
      </div>

      {/* Animated Brand Name Section */}
      <div className="relative my-8 md:my-12">
        <div className="text-center px-4">
          <div 
            className="text-[25vw] font-bold font-montserrat leading-[0.75] normal-case tracking-tighter text-white inline-flex justify-center flex-wrap select-none"
            style={{ fontFamily: "var(--font-montserrat), 'Montserrat', sans-serif" }}
          >
            {footerBrandName.split("").map((letter, i) => (
              <motion.span key={i} custom={i} initial="hidden" whileInView="visible" viewport={{ once: false, amount: 0.1 }} variants={letterVariants} className="inline-block">{letter}</motion.span>
            ))}
          </div>
        </div>
      </div>

      <div className="container mx-auto px-2 sm:px-4 md:px-8 relative z-20">
        {/* One line on wide screens; stacked and centred below that. */}
        <div className="flex flex-col items-center gap-6 pt-10 xl:grid xl:grid-cols-[1fr_auto_1fr] border-t border-white/10">
          <p className="text-white/50 text-[9px] font-bold tracking-widest text-center xl:text-left">
            <span className="normal-case">{copyrightText}</span> | Designed by <a href="https://mohsindesigns.com/" target="_blank" rel="noopener noreferrer" className="hover:text-white underline transition-colors">Mohsin Designs</a>
          </p>
          <div className="flex flex-wrap items-center justify-center gap-6">
            {showPrivacy && (
              <Link href={privacyUrl} className="text-white/50 hover:text-white text-[9px] font-bold uppercase tracking-widest transition-colors">
                {privacyLabel}
              </Link>
            )}
            {showTerms && (
              <Link href={termsUrl} className="text-white/50 hover:text-white text-[9px] font-bold uppercase tracking-widest transition-colors">
                {termsLabel}
              </Link>
            )}
            {showSitemap && (
              <Link href={sitemapUrl} className="text-white/50 hover:text-white text-[9px] font-bold uppercase tracking-widest transition-colors">
                {sitemapLabel}
              </Link>
            )}
          </div>
          <PaymentMarks marks={paymentMarks} secure={showSecureBadge} className="xl:justify-self-end" />
        </div>
      </div>
    </footer>
  );
}
