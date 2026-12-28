import mongoose from 'mongoose';

const SubNavItemSchema = new mongoose.Schema({
  id: { type: String, default: () => Math.random().toString(36).substring(2, 11) },
  label: { type: String, required: true },
  type: { type: String, enum: ['cms_page', 'product_category', 'custom_url', 'external_url'], default: 'custom_url' },
  value: { type: String, default: '' },
  openInNewTab: { type: Boolean, default: false },
  order: { type: Number, default: 0 }
}, { _id: false });

const NavItemSchema = new mongoose.Schema({
  id: { type: String, default: () => Math.random().toString(36).substring(2, 11) },
  label: { type: String, required: true },
  type: { type: String, enum: ['cms_page', 'page', 'product', 'product_category', 'custom_url', 'external_url', 'mega_menu', 'dropdown_category', 'dropdown_product', 'dropdown_custom'], default: 'custom_url' },
  value: { type: String, default: '' },
  href: { type: String, default: '' },
  labelHref: { type: String, default: '' }, // optional link URL for mega menu / dropdown labels
  openInNewTab: { type: Boolean, default: false },
  enabled: { type: Boolean, default: true },
  hasMegaMenu: { type: Boolean, default: false }, // legacy field
  dropdownType: { type: String, enum: ['none', 'simple', 'mega'], default: 'none' }, // legacy field
  subItems: [SubNavItemSchema],
  megaCategoryIds: [String],
  dropdownCategoryIds: [String],
  dropdownProductIds: [String],
  order: { type: Number, default: 0 }
}, { strict: false, _id: false });

const SocialLinkSchema = new mongoose.Schema({
  platform: { type: String },
  url: { type: String, default: '' },
  enabled: { type: Boolean, default: false }
}, { _id: false });

const FooterCustomLinkSchema = new mongoose.Schema({
  id: { type: String, default: () => Math.random().toString(36).substring(2, 11) },
  label: { type: String, default: '' },
  url: { type: String, default: '' },
  order: { type: Number, default: 0 }
}, { _id: false });

// Dynamic footer column — each column is independently typed
const FooterColumnSchema = new mongoose.Schema({
  id: { type: String, default: () => Math.random().toString(36).substring(2, 11) },
  type: { type: String, enum: ['newsletter', 'collections', 'blog_posts', 'pages', 'custom_links'], default: 'custom_links' },
  heading: { type: String, default: '' },
  order: { type: Number, default: 0 },
  // type=collections
  categoryIds: [String],
  // type=blog_posts
  blogIds: [String],
  // type=pages
  pageIds: [String],
  // type=custom_links
  customLinks: [FooterCustomLinkSchema],
  // type=newsletter: a Footer-type sign-up form (Email Marketing > Sign-up forms); empty = the plain email box
  formId: { type: String, default: '' },
}, { _id: false });

const SiteConfigSchema = new mongoose.Schema({
  key: { type: String, default: 'main' },
  disableSearchEngineIndexing: { type: Boolean, default: false },

  // ─── General / Brand ──────────────────────────────────────
  brand: {
    name: String,
    tagline: String,
    description: String,
    footerBrandName: String,      // animated brand name in footer
    copyrightText: String,        // e.g. "PAIRO — ALL RIGHTS RESERVED © 2026"
    privacyUrl: String,
    termsUrl: String,
    whatsappNumber: String,
    whatsappUrl: String,
  },

  // ─── Header Configuration ──────────────────────────────────
  headerConfig: {
    logoUrl: { type: String, default: '' },       // dynamic logo from Media Library
    navItems: [NavItemSchema],                     // full navigation menu
    megaCategoryIds: [String],                     // selected category slugs for mega menu
    topOffers: [String],                           // rotating offer messages in top bar
  },

  // ─── Footer Configuration ──────────────────────────────────
  footerConfig: {
    logoUrl: { type: String, default: '' },        // dynamic footer logo
    // ── Dynamic columns (new system) ──────────────────────────
    footerColumns: [FooterColumnSchema],           // fully dynamic column array
    // ── Bottom Links (Privacy, Terms, Sitemap) ────────────────
    privacyLabel: { type: String, default: 'Privacy' },
    privacyUrl: { type: String, default: '' },
    privacyPageSlug: { type: String, default: '' },
    showPrivacyLink: { type: Boolean, default: true },
    termsLabel: { type: String, default: 'Terms' },
    termsUrl: { type: String, default: '' },
    termsPageSlug: { type: String, default: '' },
    showTermsLink: { type: Boolean, default: true },
    sitemapLabel: { type: String, default: 'Sitemap' },
    sitemapUrl: { type: String, default: '/sitemap' },
    showSitemapLink: { type: Boolean, default: true },
    // ── Payment logos and SSL badge (src/lib/paymentMarks.js); no saved list = all logos ──
    paymentMarks: { type: [String], default: undefined },
    showSecureBadge: { type: Boolean, default: true },
    // ── Legacy fields (backward compat — used when footerColumns is empty) ──
    newsletterHeading: { type: String, default: 'Elite List' },
    newsletterDescription: { type: String, default: '' },
    newsletterPlaceholder: { type: String, default: 'JOIN THE LIST' },
    newsletterButtonText: { type: String, default: 'Subscribe' },
    footerCategoryIds: [String],
    footerBlogIds: [String],
    footerBlogHeading: { type: String, default: 'Blog' },
    footerCustomLinks: [FooterCustomLinkSchema],
    footerCustomLinksHeading: { type: String, default: 'Information' },
  },

  // ─── Social Links ──────────────────────────────────────────
  socialLinks: [SocialLinkSchema],

  // ─── Site Popup Configuration (legacy) ─────────────────────
  // Replaced by Email Marketing > Sign-up forms: the first storefront load / forms list after the update copies this
  // into a sign-up form once (src/lib/signupForms/server.js, ensureLegacyPopupMigrated) and records the date here.
  signupFormsMigratedAt: { type: Date, default: null },
  popup: {
    enabled: { type: Boolean, default: false },
    // 'announcement': banner + button link. 'newsletter': an email sign-up form (subscribes the
    // visitor in Email Marketing through /api/newsletter/subscribe).
    kind: { type: String, enum: ['announcement', 'newsletter'], default: 'announcement' },
    emailPlaceholder: { type: String, default: '' },
    submitLabel: { type: String, default: '' },
    successMessage: { type: String, default: '' },
    smallPrint: { type: String, default: '' },
    bannerUrl: { type: String, default: '' },
    badgeText: { type: String, default: '' },
    title: { type: String, default: '' },
    description: { type: String, default: '' },
    buttonLabel: { type: String, default: '' },
    buttonLink: { type: String, default: '' },
    openInNewTab: { type: Boolean, default: false },
    delaySeconds: { type: Number, default: 1 },
    frequency: { type: String, enum: ['session', 'daily', 'always'], default: 'session' },
    // Page targeting: 'all' pages, only the pages in pagePaths ('include'), or every page except them ('exclude').
    // Paths are stored normalised ("/collections/sale"; a trailing "/*" also covers everything under it).
    pageRule: { type: String, enum: ['all', 'include', 'exclude'], default: 'all' },
    pagePaths: { type: [String], default: [] },
  },

  // ─── Floating "Reviews" side tab ────────────────────
  floatingReviews: {
    enabled: { type: Boolean, default: true },
    label: { type: String, default: 'Reviews' },
    topOffset: { type: Number, default: 50 }, // vertical position, % of viewport height
  },

  // ─── Store Commerce Settings ───────────────────────────────────────────────
  // Global defaults used by the shipping engine, tax service, and checkout
  commerce: {
    storeCurrency: { type: String, default: 'USD' },              // ISO 4217 currency code
    weightUnit:    { type: String, enum: ['kg', 'lb'], default: 'kg' },
    dimensionUnit: { type: String, enum: ['cm', 'in'], default: 'cm' },
    paymentMethods: {
      cardEnabled: { type: Boolean, default: true },
      codEnabled:  { type: Boolean, default: true },
    },
    shippingEnabled: { type: Boolean, default: true },
    // Countries checkout refuses (ISO 3166-1 alpha-2 codes), edited in Settings > Shipping > Blocked countries.
    // undefined = never saved, so the built-in default list in src/lib/restrictedCountries.js applies; [] = none blocked.
    blockedCountries: { type: [String], default: undefined },
    blockedCountriesMessage: { type: String, default: '' },        // shown to the shopper; empty = the default message
    // DHL Express (MyDHL API), Settings > Shipping > DHL Express. Read through src/lib/dhl/client.js only.
    dhl: {
      enabled:       { type: Boolean, default: false },
      environment:   { type: String, enum: ['test', 'production'], default: 'test' },
      username:      { type: String, default: '' },
      passwordEnc:   { type: String, default: '' },               // encrypted at rest; never sent to the browser
      accountNumber: { type: String, default: '' },               // DHL shipper account (9 digits)
      productCodeInternational: { type: String, default: 'P' },   // EXPRESS WORLDWIDE (non-documents)
      productCodeDomestic:      { type: String, default: 'N' },   // DOMESTIC EXPRESS
      incoterm:            { type: String, default: 'DAP' },
      contentsDescription: { type: String, default: 'Leather apparel' },
      hsCode:              { type: String, default: '' },          // commodity code on the customs invoice
      // Courier pickup defaults (src/lib/dhl/pickup.js): when the parcels are ready, when the shop closes, where.
      pickup: {
        readyTime:    { type: String, default: '10:00' },
        closeTime:    { type: String, default: '18:00' },
        location:     { type: String, default: 'Reception' },
        locationType: { type: String, default: 'business' },
        instructions: { type: String, default: '' },
      },
      manufacturerCountry: { type: String, default: 'PK' },
      shipper: {
        companyName:  { type: String, default: '' },
        fullName:     { type: String, default: '' },
        phone:        { type: String, default: '' },
        email:        { type: String, default: '' },
        addressLine1: { type: String, default: '' },
        addressLine2: { type: String, default: '' },
        cityName:     { type: String, default: '' },
        postalCode:   { type: String, default: '' },
        countryCode:  { type: String, default: 'PK' },
        // Tax registration numbers (VAT, EORI, IOSS...) sent to DHL and printed on the customs invoice.
        registrationNumbers: {
          type: [{ _id: false, typeCode: String, number: String, issuerCountryCode: String }],
          default: [],
        },
      },
      defaultPackage: {                                            // kg / cm, pre-fills the shipment form
        weight: { type: Number, default: 2 },
        length: { type: Number, default: 40 },
        width:  { type: Number, default: 30 },
        height: { type: Number, default: 10 },
      },
      lastTest: { at: { type: Date }, ok: { type: Boolean }, message: { type: String } },
      // The undertaking letter for DHL (Settings › Shipping › DHL Express › Undertaking). Read through
      // src/lib/undertaking.js undertakingSettings(), which fills in every default (Farman Traders letterhead…).
      undertaking: {
        enabled: { type: Boolean },
        letterhead: {
          companyName: { type: String },
          address: { type: String },
          phone: { type: String },
          email: { type: String },
          logoUrl: { type: String },
        },
        addressee: { type: String },
        intro: { type: String },
        materialClauses: { type: Map, of: String, default: undefined },
        generalPoints: { type: [String], default: undefined },
        signatories: { type: [{ _id: false, name: String, title: String, signatureUrl: String }], default: undefined },
        useSignatureImages: { type: Boolean },
        stampUrl: { type: String },
      },
    },
    // Monthly sales target (Analytics > Sales Report), saved by /api/admin/reports/sales-target only. 0 = none set.
    salesTarget: {
      monthly:   { type: Number, default: 0 },
      updatedAt: { type: Date },
    },
    // US sales tax thresholds (Analytics > Sales Tax Thresholds), saved by /api/admin/reports/sales-tax only.
    // Built-in rules live in src/lib/salesTax.js; states{} holds staff's own rule for a state, registrations{} where the store collects tax.
    salesTaxNexus: {
      alertPercent: { type: Number },
      states: { type: Map, of: new mongoose.Schema({ amount: Number, transactions: Number, rule: String, period: String }, { _id: false }), default: undefined },
      registrations: { type: Map, of: new mongoose.Schema({ registered: Boolean, since: String, note: String }, { _id: false }), default: undefined },
      updatedAt: { type: Date },
    },
    // Abandoned-cart recovery emails (Admin > Orders > Abandoned Carts > Recovery emails)
    abandonedCart: {
      enabled:      { type: Boolean },                           // default on
      idleMinutes:  { type: Number },                            // quiet time before a cart is emailed (default 30)
      maxAgeHours:  { type: Number },                            // never email carts older than this (default 72)
      lastRun: {                                                 // result of the latest scan: shows if the scheduler is alive
        at: { type: Date }, trigger: { type: String }, scanned: { type: Number }, sent: { type: Number }, failed: { type: Number }, error: { type: String },
      },
    },
  },

  // ─── Legacy fields kept for backward compatibility ─────────
  navigation: {
    offers: [String],
    links: [{ name: String, href: String, hasMegaMenu: Boolean }]
  },
  hero: {
    badge: { type: String, default: '' },
    slides: [{ id: Number, badge: String, title: String, subtitle: String, image: String, mobileImage: String, buttonText: String, link: String }],
    labels: Object,
    stats: [{ value: String, label: String }],
    brands: [String],
    marqueeItems: [String]
  },
  categories: {
    title: String,
    label: String,
    viewAll: String,
    items: [{ name: String, slug: String, image: String, className: String }]
  },
  footer: {
    newsletterTitle: String,
    sections: [{ title: String, links: [{ name: String, href: String }] }]
  },
  products: {
    labels: Object
  },
  testimonials: {
    title: String,
    label: String,
    buttonText: String,
    verifiedLabel: String,
    perspectiveLabel: String,
    reviews: [Object]
  },
  blogs: {
    title: String,
    label: String,
    readMore: String,
    featuredProduct: Object,
    posts: [Object]
  }
}, { timestamps: true, strict: false });

delete mongoose.models.SiteConfig;
export default mongoose.model('SiteConfig', SiteConfigSchema);
