import { Inter, Inter_Tight, Lora, Anton, Poppins, Montserrat, Instrument_Serif } from "next/font/google";
import "./globals.css";
import { CartProvider } from "@/context/CartContext";
import AuthProvider from "@/components/providers/AuthProvider";
import dbConnect from "@/lib/db";
import SiteConfig from "@/models/SiteConfig";
import Category from "@/models/Category";
import Blog from "@/models/Blog";
import Page from "@/models/Page";
import Product from "@/models/Product";
import { getActiveSaleCountdown } from "@/lib/saleCountdown";
import { getStorefrontPricing } from "@/lib/storefrontPricing";
import { ensureLegacyPopupMigrated, liveFormsForSite } from "@/lib/signupForms/server";
import { SiteProvider } from "@/context/SiteContext";
import LayoutWrapper from "@/components/layout/LayoutWrapper";
import ScriptLoader from "@/components/common/ScriptLoader";
import ThemeStyle from "@/components/common/ThemeStyle";
import ClientToaster from "@/components/common/ClientToaster";
import { PopupProvider } from "@/context/PopupContext";
import { cache, Suspense } from "react";
import CookieConsent from "@/components/common/CookieConsent";
import AffiliateTracker from "@/components/common/AffiliateTracker";
import SiteAnalyticsTracker from "@/components/common/SiteAnalyticsTracker";
import PinterestIdentity from "@/components/common/PinterestIdentity";
import { PINTEREST_BOOT_SCRIPT } from "@/lib/pinterestBootScript";
import SecurityShield from "@/components/common/SecurityShield";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const poppins = Poppins({ subsets: ["latin"], weight: ["300", "400", "500", "600", "700"], variable: "--font-poppins" });
// The storefront's display face (revamp): headings, prices on the product page, editorial lines.
const anton = Anton({ subsets: ["latin"], weight: "400", variable: "--font-anton", display: "swap" });
const lora = Lora({ subsets: ["latin"], weight: ["400", "500", "600"], style: ["normal", "italic"], variable: "--font-lora", display: "swap" });
const instrumentSerif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-instrument", display: "swap" });
// Display face of the store preview (src/components/store): tight modern grotesk for headlines.
const interTight = Inter_Tight({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-inter-tight", display: "swap" });
const montserrat = Montserrat({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800", "900"], variable: "--font-montserrat" });

export const revalidate = 60; // Enable ISR, cache public pages for 60 seconds

const getSiteConfig = cache(async () => {
  await dbConnect();
  return await SiteConfig.findOne({ key: 'main' }).maxTimeMS(4000).lean() || null;
});

export async function generateMetadata() {
  try {
    const config = await getSiteConfig();
    const isGlobalNoIndex = config?.disableSearchEngineIndexing === true;
    const robotsString = isGlobalNoIndex
      ? "noindex, nofollow"
      : "index, follow, max-video-preview:-1, max-image-preview:large, max-snippet:-1";

    if (config?.brand) {
      const name = config.brand.name || "Pairo";
      const tagline = config.brand.tagline || "Premium Shearling Jackets";
      const title = tagline ? `${name} | ${tagline}` : name;
      const metadata = {
        title,
        description: config.brand.description || "Experience the ultimate warmth and luxury with Pairo's handcrafted shearling jackets.",
        metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://pairolifestyle.com"),
        robots: robotsString,
      };

      if (config.brand.faviconUrl) {
        const bustUrl = `${config.brand.faviconUrl}?v=${Date.now()}`;
        metadata.icons = {
          icon: [
            { url: bustUrl, type: 'image/png' },
            { url: bustUrl, sizes: '192x192', type: 'image/png' },
            { url: bustUrl, sizes: '512x512', type: 'image/png' },
          ],
          shortcut: bustUrl,
          apple: bustUrl,
        };
      }

      return metadata;
    }
  } catch (error) {
    console.error("Failed to generate metadata", error);
  }

  return {
    title: "Pairo | Premium Shearling Jackets",
    description: "Experience the ultimate warmth and luxury with Pairo's handcrafted shearling jackets.",
    metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://pairolifestyle.com"),
    robots: "noindex, nofollow",
  };
}

const QUERY_TIMEOUT_MS = 4000;

export default async function RootLayout({ children }) {
  let storeName = "PAIRO"; // the brand on product events, as in the catalog feed
  let sanitizedConfig = {
    brand: { name: "Pairo", tagline: "Premium Shearling", footerBrandName: "PAIRO", copyrightText: "PAIRO — ALL RIGHTS RESERVED © 2026", privacyUrl: "#", termsUrl: "#" },
    navigation: { links: [], offers: ["Welcome to Pairo Store"] },
    headerConfig: { logoUrl: '', navItems: [], megaCategoryIds: [], topOffers: ["Welcome to Pairo Store"] },
    footerConfig: { logoUrl: '', newsletterHeading: 'Elite List', newsletterPlaceholder: 'JOIN THE LIST', footerCategoryIds: [], footerBlogIds: [], footerCustomLinks: [], footerCustomLinksHeading: 'Information' },
    socialLinks: [],
    hero: { slides: [], badge: "", labels: { viewCollection: "View Collection" } },
    footer: { sections: [{}, { links: [] }] },
    categories: { items: [] },
    popup: { enabled: false },
    _signupForms: [],
    floatingReviews: { enabled: true, label: 'Reviews', topOffset: 50 },
    _dbCategories: [],
    _dbPages: [],
    _dbBlogs: [],
    _saleCountdown: null,
    _storePricing: null,
  };

  try {
    await dbConnect();

    // 1. Fetch SiteConfig first to determine exactly which products are needed for the nav menu
    const config = await getSiteConfig();
    storeName = config?.siteName || storeName;

    let productIdsToFetch = [];
    if (config?.headerConfig?.navItems) {
      config.headerConfig.navItems.forEach(item => {
        if (item.type === 'dropdown_product' && item.dropdownProductIds) {
          productIdsToFetch.push(...item.dropdownProductIds);
        }
      });
    }

    // Run remaining DB reads in parallel
    const [catsResult, pagesResult, blogsResult, prodsResult] = await Promise.allSettled([
      Category.find({ status: 'Published', isDeleted: { $in: [false, null] } })
        .select('name slug image banner showBannerOverlay showComingSoon comingSoonText description content type faqs faqSchemaCustom showInFilters')
        .sort({ name: 1 })
        .maxTimeMS(QUERY_TIMEOUT_MS)
        .lean(),
      Page.find({ status: 'Published', isDeleted: { $ne: true } })
        .select('title slug template')
        .sort({ title: 1 })
        .maxTimeMS(QUERY_TIMEOUT_MS)
        .lean(),
      Blog.find({ status: 'Published', isDeleted: { $ne: true } })
        .select('title slug image category createdAt')
        .sort({ createdAt: -1 })
        .limit(50)
        .maxTimeMS(QUERY_TIMEOUT_MS)
        .lean(),
      productIdsToFetch.length > 0 ? Product.find({ 
        _id: { $in: productIdsToFetch }, 
        status: { $ne: 'Draft' }, 
        isDeleted: { $ne: true } 
      })
        .select('name slug price image images primaryCategory categories')
        .populate('categories')
        .populate('primaryCategory')
        .maxTimeMS(QUERY_TIMEOUT_MS)
        .lean() : Promise.resolve([])
    ]);

    const dbCategoriesRaw = catsResult.status === 'fulfilled' ? (catsResult.value || []) : [];
    const dbPages = pagesResult.status === 'fulfilled' ? (pagesResult.value || []) : [];
    const dbBlogs = blogsResult.status === 'fulfilled' ? (blogsResult.value || []) : [];
    const dbProducts = prodsResult.status === 'fulfilled' ? (prodsResult.value || []) : [];


    // Compute product counts in a single aggregation pipeline to avoid N+1 queries
    const categoryCounts = await Product.aggregate([
      { $match: { isDeleted: { $ne: true }, status: 'Published' } },
      { $unwind: '$categories' },
      { $group: { _id: '$categories', count: { $sum: 1 } } }
    ]);

    const countMap = {};
    categoryCounts.forEach(c => {
      if (c._id) {
        countMap[c._id.toString()] = c.count;
      }
    });

    // Every page ships this list to the client (Navbar/Footer/Search/Shop), so drop the heavy
    // per-category page content (rich HTML, FAQs, SEO, size charts) — it made each page ~1MB+ heavier.
    const dbCategories = dbCategoriesRaw.map(({ content, faqs, faqSchemaCustom, seo, sizeChart, deletedAt, ...cat }) => {
      if (cat.type === 'product' || !cat.type) {
        return { ...cat, productCount: countMap[cat._id.toString()] || 0 };
      }
      return cat;
    });

    if (config) {
      // Every visitor's page carries this config, so `commerce` is cut down to what the shop reads (cart, drawer,
      // checkout): never the DHL credentials and shipper details, the blocked-countries settings or scheduler records.
      const { commerce: allCommerce, ...publicConfig } = JSON.parse(JSON.stringify(config));
      const commerce = allCommerce
        ? {
            storeCurrency: allCommerce.storeCurrency,
            weightUnit: allCommerce.weightUnit,
            dimensionUnit: allCommerce.dimensionUnit,
            paymentMethods: allCommerce.paymentMethods,
            shippingEnabled: allCommerce.shippingEnabled,
          }
        : undefined;
      sanitizedConfig = {
        ...sanitizedConfig,
        ...publicConfig,
        ...(commerce ? { commerce } : {}),
        popup: config.popup || { enabled: false },
        floatingReviews: { enabled: true, label: 'Reviews', topOffset: 50, ...(config.floatingReviews || {}) },
      };
    }

    // Inject resolved DB data for Navbar/Footer dynamic rendering
    sanitizedConfig._dbCategories = JSON.parse(JSON.stringify(dbCategories));
    sanitizedConfig._dbPages = JSON.parse(JSON.stringify(dbPages));
    // Menu/footer only need title + slug; the home "journal" section needs the card fields. Both come from
    // the same query, so the very first paint already shows the real latest posts (no demo content, no flash).
    sanitizedConfig._dbBlogs = JSON.parse(JSON.stringify(dbBlogs.map((b) => ({ _id: b._id, title: b.title, slug: b.slug }))));
    sanitizedConfig._homeBlogs = JSON.parse(JSON.stringify(dbBlogs.slice(0, 12)));
    sanitizedConfig._dbProducts = JSON.parse(JSON.stringify(dbProducts));

    // Live sign-up forms (Email Marketing › Sign-up forms): popups, slide-ins, top bars, footer and page-section forms.
    // The first load after the update also turns the old Settings › General › Popup into a form (once).
    try {
      await ensureLegacyPopupMigrated(config);
      sanitizedConfig._signupForms = JSON.parse(JSON.stringify(await liveFormsForSite()));
    } catch (err) {
      console.error("Layout sign-up forms lookup failed:", err.message);
    }

    // Live automatic coupon + automatic promotions, for the shared price display (src/lib/displayPricing.js): every
    // product card, the product page, the cart and the checkout read it from the site context (no fetch per card).
    // Coupon / promotion saves revalidate this layout; the client also re-checks the dates against its own clock.
    sanitizedConfig._storePricing = await getStorefrontPricing();

    // Countdown banner of the live sale coupon (Admin → Coupons → "Countdown banner"); null when none is on.
    try {
      sanitizedConfig._saleCountdown = await getActiveSaleCountdown();
    } catch (err) {
      console.error("Layout sale countdown lookup failed:", err.message);
    }

  } catch (error) {
    // dbConnect() itself failed — all data remains at defaults, app still renders
    console.error("Layout DB connection failed:", error.message);
  }

  // Anti-inspect lockdown is OFF by default: its DevTools heuristics (outer/inner window size gap,
  // debugger timing) false-positive on mobile and in-app browsers (Instagram/Facebook ad traffic),
  // calling window.stop() and blanking the page for real shoppers. Opt in with
  // PAIRO_ENABLE_ANTI_INSPECT=true only if you accept that risk.
  const isProduction = process.env.PAIRO_ENABLE_ANTI_INSPECT === "true";

  return (
      <html lang="en" className={`${inter.variable} ${instrumentSerif.variable} ${interTight.variable} ${lora.variable} ${anton.variable}`}>
        <head>
          <ScriptLoader location="head" />
          <script dangerouslySetInnerHTML={{ __html: PINTEREST_BOOT_SCRIPT }} />
          <ThemeStyle />
          {isProduction && (
            <script
              id="pairo-anti-inspect-init"
              dangerouslySetInnerHTML={{
                __html: `
                  (function() {
                    try {
                      var p = window.location.pathname || '';
                      if (p.startsWith('/admin')) return;
                      // Checked again on every event: a client-side navigation from the shop into /admin keeps this
                      // script running, and its blockers must not break the admin (builder drag, rich-text selection).
                      var inAdmin = function() { return (window.location.pathname || '').indexOf('/admin') === 0; };
                      var editable = function(e) {
                        var el = e.target && e.target.nodeType === 3 ? e.target.parentElement : e.target;
                        return !!(el && el.isContentEditable);
                      };

                      var abortAndLockdown = function() {
                        try {
                          if (typeof window.stop === 'function') window.stop();
                        } catch(e) {}
                        try {
                          document.documentElement.innerHTML = '';
                        } catch(e) {}
                        try {
                          Function('debugger')();
                        } catch(e) {}
                      };

                      // 1. Instant check for Docked DevTools (bottom, side)
                      var wDiff = window.outerWidth - window.innerWidth;
                      var hDiff = window.outerHeight - window.innerHeight;
                      if (wDiff > 320 || hDiff > 250) {
                        abortAndLockdown();
                        return;
                      }

                      // 2. Instant check for Detached DevTools (Network tab, Elements, etc.)
                      var t0 = performance.now();
                      debugger;
                      var t1 = performance.now();
                      if (t1 - t0 > 200) {
                        abortAndLockdown();
                        return;
                      }

                      // 3. Continuous anti-debugger trap loop (silent lockdown, no page shown)
                      setInterval(function() {
                        if (document.hidden || inAdmin()) return;
                        var start = performance.now();
                        (function() { return Function('debugger')(); })();
                        if (performance.now() - start > 200) {
                          abortAndLockdown();
                        }
                      }, 250);

                      // Early contextmenu & drag prevention
                      document.addEventListener('contextmenu', function(e) {
                        if (inAdmin()) return;
                        e.preventDefault();
                        e.stopPropagation();
                        return false;
                      }, true);

                      document.addEventListener('dragstart', function(e) {
                        if (inAdmin()) return;
                        e.preventDefault();
                        return false;
                      }, true);

                      // Early copy, cut & selection prevention outside form inputs
                      document.addEventListener('copy', function(e) {
                        if (inAdmin() || editable(e)) return;
                        var t = (e.target && e.target.tagName || '').toLowerCase();
                        if (t !== 'input' && t !== 'textarea') {
                          e.preventDefault();
                          return false;
                        }
                      }, true);

                      document.addEventListener('cut', function(e) {
                        if (inAdmin() || editable(e)) return;
                        var t = (e.target && e.target.tagName || '').toLowerCase();
                        if (t !== 'input' && t !== 'textarea') {
                          e.preventDefault();
                          return false;
                        }
                      }, true);

                      document.addEventListener('selectstart', function(e) {
                        if (inAdmin() || editable(e)) return;
                        var t = (e.target && e.target.tagName || '').toLowerCase();
                        if (t !== 'input' && t !== 'textarea') {
                          e.preventDefault();
                          return false;
                        }
                      }, true);

                      // Early DevTools and Screenshot shortcuts interception
                      window.addEventListener('keydown', function(e) {
                        if (inAdmin()) return;
                        var k = (e.key || '').toLowerCase();
                        var isCtrl = e.ctrlKey || e.metaKey;

                        // PrintScreen or Snipping Tool
                        if (e.keyCode === 44 || k === 'printscreen' || (isCtrl && e.shiftKey && (k === 's' || e.keyCode === 83))) {
                          e.preventDefault();
                          e.stopPropagation();
                          return false;
                        }

                        // F12 key
                        if (e.keyCode === 123 || k === 'f12') {
                          e.preventDefault();
                          e.stopPropagation();
                          abortAndLockdown();
                          return false;
                        }

                        // Ctrl/Cmd + Shift + (I, J, C, K, E, P)
                        if (isCtrl && e.shiftKey && (k === 'i' || k === 'j' || k === 'c' || k === 'k' || k === 'e' || k === 'p')) {
                          e.preventDefault();
                          e.stopPropagation();
                          abortAndLockdown();
                          return false;
                        }

                        // Ctrl/Cmd + U (View Source) or S (Save Page)
                        if (isCtrl && (k === 'u' || e.keyCode === 85 || k === 's' || e.keyCode === 83)) {
                          e.preventDefault();
                          e.stopPropagation();
                          if (k === 'u') abortAndLockdown();
                          return false;
                        }
                      }, true);
                    } catch(err) {}
                  })();
                `,
              }}
            />
          )}
        </head>
        <body className={`${inter.variable} ${poppins.variable} ${montserrat.variable} ${instrumentSerif.variable} font-sans antialiased`}>
          {isProduction && <SecurityShield />}
          <ScriptLoader location="body_top" />
        <AuthProvider>
          <PopupProvider>
            <ClientToaster position="top-right" />
            <CookieConsent text={sanitizedConfig.notices?.cookieConsent} />
            <PinterestIdentity brand={storeName} />
            <Suspense fallback={null}>
              <AffiliateTracker />
            </Suspense>
            <Suspense fallback={null}>
              <SiteAnalyticsTracker />
            </Suspense>
            <SiteProvider initialData={sanitizedConfig}>
              <CartProvider>
                <LayoutWrapper>
                  {children}
                </LayoutWrapper>
              </CartProvider>
            </SiteProvider>
          </PopupProvider>
        </AuthProvider>
        <ScriptLoader location="body_bottom" />
      </body>
    </html>
  );
}
