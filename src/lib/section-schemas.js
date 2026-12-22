export const SECTION_SCHEMAS = {
  hero_slider: {
    name: "Hero Slider",
    icon: "Layout",
    fields: [
      { name: "badge", label: "Hero Badge / Tagline (Default)", type: "text" },
      { name: "slides", label: "Slides", type: "repeater", fields: [
        { name: "badge", label: "Slide Badge (e.g. Handcrafted Luxury)", type: "text" },
        { name: "title", label: "Title", type: "text" },
        { name: "subtitle", label: "Subtitle", type: "textarea" },
        { name: "image", label: "Image URL", type: "image" },
        { name: "mobileImage", label: "Mobile Image URL", type: "image" },
        { name: "buttonText", label: "Button Text", type: "text" },
        { name: "link", label: "Button Link", type: "text" }
      ]},
      { name: "brand", label: "Brand Settings", type: "group", fields: [
        { name: "tagline", label: "Tagline / Badge Fallback", type: "text" }
      ]},
      { name: "labels", label: "Labels", type: "group", fields: [
        { name: "viewCollection", label: "View Collection Label", type: "text" },
        { name: "viewCollectionLink", label: "View Collection Link", type: "text" }
      ]},
      { name: "marqueeItems", label: "Marquee Items", type: "repeater", fields: [
        { name: "text", label: "Display Text", type: "text" },
        { name: "icon", label: "Icon Name", type: "icon" }
      ]}
    ]
  },
  trust_badges: {
    name: "Trust Badges & Stats",
    icon: "Shield",
    fields: [
      {
        name: "items",
        label: "Badges & Stats Items",
        type: "repeater",
        fields: [
          { name: "title", label: "Stat / Badge Title (e.g. Real Lambskin)", type: "text" },
          { name: "description", label: "Description / Subtitle (e.g. Leather)", type: "text" },
          { name: "icon", label: "Icon from Library", type: "icon" },
          { name: "customIcon", label: "Or Upload Custom Icon Image", type: "image" },
          { name: "link", label: "Optional Link URL", type: "text" }
        ]
      }
    ]
  },
  dual_category_banner: {
    name: "Side-by-Side Category Banners",
    icon: "Grid",
    fields: [
      {
        name: "banners",
        label: "Banners (Side by Side)",
        type: "repeater",
        fields: [
          { name: "image", label: "Banner Image", type: "image" },
          { name: "heading", label: "Heading (Bottom Center - Leave empty to hide)", type: "text" },
          { name: "buttonText", label: "Button Text (Bottom Center - Leave empty to hide)", type: "text" },
          { name: "link", label: "Link URL", type: "text" }
        ]
      }
    ]
  },
  product_grid: {
    name: "Product Collection",
    icon: "ShoppingBag",
    fields: [
      { name: "title", label: "Section Title", type: "text" },
      { name: "seriesLabel", label: "Series Label (Badge)", type: "text" },
      { name: "ctaLabel", label: "CTA Button Text", type: "text" },
      { name: "ctaLink", label: "CTA Button Link (e.g. /shop or /jackets - leave empty for /shop)", type: "text" },
      { name: "showType", label: "Display Type", type: "select", default: "collection", options: [
        { label: "Collection", value: "collection" },
        { label: "Specific Products", value: "products" }
      ]},
      { name: "collectionId", label: "Select Collection", type: "select", options: "categories", dependsOn: "showType", visibleIf: "collection" },
      { name: "productIds", label: "Select Products (Max 16)", type: "multiselect", options: "products", max: 16, dependsOn: "showType", visibleIf: "products" },
      { name: "limit", label: "Product Limit (Collection only, Max 16)", type: "number", default: 16, dependsOn: "showType", visibleIf: "collection" },
      { name: "layoutType", label: "Layout", type: "select", default: "grid", options: [
        { label: "Grid (4 across on desktop, 2 on phones)", value: "grid" },
        { label: "Sliding rail", value: "carousel" }
      ]}
    ]
  },
  price_range_showcase: {
    name: "Price Range Showcase",
    icon: "ShoppingBag",
    fields: [
      { name: "eyebrow", label: "Eyebrow Text (small line above the title)", type: "text", default: "Shop by budget" },
      { name: "title", label: "Section Title", type: "text", default: "Find your piece" },
      { name: "subtitle", label: "Subtitle", type: "textarea" },
      { name: "background", label: "Background", type: "select", default: "light", options: [
        { label: "Light", value: "light" },
        { label: "Dark", value: "dark" }
      ]},
      { name: "layout", label: "Product Layout", type: "select", default: "grid", options: [
        { label: "Grid", value: "grid" },
        { label: "Horizontal scroll", value: "scroller" }
      ]},
      { name: "columns", label: "Columns on desktop (grid layout)", type: "select", default: "4", options: [
        { label: "2 columns", value: "2" },
        { label: "3 columns", value: "3" },
        { label: "4 columns", value: "4" }
      ]},
      { name: "productsPerRange", label: "Products shown per range (max 16)", type: "number", default: 8 },
      { name: "exploreLabel", label: "Explore Button Text", type: "text", default: "Explore More" },
      { name: "shuffle", label: "Shuffle products on every visit", type: "select", default: "yes", options: [
        { label: "Yes", value: "yes" },
        { label: "No", value: "no" }
      ]},
      { name: "showCount", label: "Show product count per range", type: "select", default: "yes", options: [
        { label: "Yes", value: "yes" },
        { label: "No", value: "no" }
      ]},
      { name: "ranges", label: "Price Ranges (add as many as you want)", type: "repeater", fields: [
        { name: "label", label: "Range Label (e.g. Everyday Essentials)", type: "text" },
        { name: "badge", label: "Badge (optional, e.g. Best Seller)", type: "text" },
        { name: "minPrice", label: "Min Price ($)", type: "number" },
        { name: "maxPrice", label: "Max Price ($) - leave empty for no upper limit", type: "number" },
        { name: "category", label: "Filter by Particular Category (optional)", type: "select", options: "categories" },
        { name: "productIds", label: "Select Particular Products for this range (optional)", type: "multiselect", options: "products" },
        { name: "sort", label: "Product order", type: "select", default: "shuffle", options: [
          { label: "Shuffle", value: "shuffle" },
          { label: "Newest first", value: "newest" },
          { label: "Price: low to high", value: "price_asc" },
          { label: "Price: high to low", value: "price_desc" }
        ]},
        { name: "visible", label: "Show this range on the site", type: "select", default: "yes", options: [
          { label: "Yes", value: "yes" },
          { label: "No (hidden)", value: "no" }
        ]}
      ]}
    ]
  },
  feature_marquee: {
    name: "Feature Marquee",
    icon: "Zap",
    fields: [
      { name: "items", label: "Marquee Items", type: "repeater", fields: [
        { name: "text", label: "Display Text", type: "text" },
        { name: "subText", label: "Sub Text (e.g. PAIRO — 26)", type: "text" },
        { name: "icon", label: "Icon", type: "icon" }
      ]},
      { name: "speed", label: "Scroll Speed (seconds)", type: "number", default: 80 }
    ]
  },
  category_showcase: {
    name: "Category Showcase",
    icon: "Grid",
    fields: [
      { name: "title", label: "Section Title", type: "text" },
      { name: "label", label: "Section Badge", type: "text" },
      { name: "viewAll", label: "View All Label", type: "text" },
      { name: "categoryIds", label: "Selected Categories", type: "multiselect", options: "categories" }
    ]
  },
  blog_grid: {
    name: "Blog Showcase",
    icon: "FileText",
    fields: [
      { name: "title", label: "Section Title", type: "text" },
      { name: "label", label: "Section Badge", type: "text" },
      { name: "blogIds", label: "Select Blogs to Show", type: "multiselect", options: "blogs" },
      { name: "readMore", label: "Read More Label", type: "text" }
    ]
  },
  rack_3d: {
    name: "3D Rack",
    icon: "Shirt",
    fields: [
      { name: "eyebrow", label: "Small label above the title", type: "text", default: "The rack" },
      { name: "title", label: "Section Title", type: "text", default: "Spin it in 3D" },
      { name: "subtitle", label: "Side text", type: "textarea", default: "Hover the rail to browse. Click any piece to spin it in 360°." },
      { name: "height", label: "Rack height in px (desktop)", type: "number", default: 720 }
    ]
  },
  testimonials: {
    name: "Testimonial Slider",
    icon: "Star",
    fields: [
      { name: "title", label: "Section Title", type: "text" },
      { name: "label", label: "Section Badge", type: "text" },
      { name: "buttonText", label: "CTA Button Text", type: "text" },
      { name: "verifiedLabel", label: "Verified Label (e.g. Verified purchase)", type: "text" },
      { name: "source", label: "Which reviews to show", type: "select", default: "manual", options: [
        { label: "The reviews typed below", value: "manual" },
        { label: "Latest approved 5-star customer reviews", value: "reviews" }
      ]},
      { name: "limit", label: "How many customer reviews (max 12)", type: "number", default: 8, dependsOn: "source", visibleIf: "reviews" },
      { name: "reviews", label: "Reviews", type: "repeater", fields: [
        { name: "name", label: "Customer Name", type: "text" },
        { name: "text", label: "Testimonial Text", type: "textarea" },
        { name: "rating", label: "Rating (1-5)", type: "number" }
      ]}
    ]
  },
  craft_story: {
    name: "Craft Story",
    icon: "Scissors",
    // A large photo beside a serif title, a paragraph and three numbered craft facts (hide, stitching, hardware).
    fields: [
      { name: "eyebrow", label: "Small line above the title", type: "text", default: "The craft" },
      { name: "title", label: "Title", type: "text", default: "Every jacket starts as a single hide" },
      { name: "description", label: "Paragraph", type: "textarea" },
      { name: "image", label: "Photo", type: "image" },
      { name: "imageAlt", label: "Photo description (for screen readers)", type: "text" },
      { name: "imagePosition", label: "Photo side on desktop", type: "select", default: "left", options: [
        { label: "Left", value: "left" },
        { label: "Right", value: "right" }
      ]},
      { name: "facts", label: "Craft facts (three)", type: "repeater", max: 3, fields: [
        { name: "title", label: "Title (e.g. The hide)", type: "text" },
        { name: "text", label: "Text", type: "textarea" }
      ]},
      { name: "ctaText", label: "Link text (leave empty to hide)", type: "text", default: "Our story" },
      { name: "ctaLink", label: "Link URL", type: "text", default: "/about" }
    ]
  },
  made_to_measure: {
    name: "Made to Measure",
    icon: "Ruler",
    // The custom-jacket service in three steps on a bone band, then one button to the custom jacket page.
    fields: [
      { name: "eyebrow", label: "Small line above the title", type: "text", default: "Made to measure" },
      { name: "title", label: "Title", type: "text", default: "A jacket cut for you, in three steps" },
      { name: "description", label: "Paragraph (optional)", type: "textarea" },
      { name: "steps", label: "Steps (three)", type: "repeater", max: 3, fields: [
        { name: "title", label: "Step title", type: "text" },
        { name: "text", label: "Step text", type: "textarea" },
        { name: "image", label: "Photo (optional)", type: "image" }
      ]},
      { name: "ctaText", label: "Button text", type: "text", default: "Start your custom jacket" },
      { name: "ctaLink", label: "Button link", type: "text", default: "/custom-jacket" }
    ]
  },
  new_year_sale: {
    name: "New Year Sale",
    icon: "Sparkles",
    // A full-width wavy band: heading, one line, countdown, one button. The discount (e.g. "30% Off") and the
    // countdown come from the live site-wide coupon (Admin → Coupons → "Apply automatically site-wide"). With no
    // such coupon live, the fallback figure is used if set, otherwise the section hides itself.
    fields: [
      { name: "eyebrow", label: "Sale name (default: the coupon's sale name)", type: "text" },
      { name: "heading", label: "Heading (default: \"<Sale name>: 30% Off\")", type: "text" },
      { name: "subheading", label: "Text under the heading", type: "textarea" },
      { name: "ctaText", label: "Button label (default: Shop now)", type: "text" },
      { name: "ctaLink", label: "Button link (default: /shop)", type: "text" },
      { name: "showCountdown", label: "Countdown to the sale's end date", type: "select", options: [
        { label: "Show", value: "show" },
        { label: "Hide", value: "hide" }
      ]},
      { name: "fallbackValue", label: "Fallback % off (only used when no site-wide coupon is live)", type: "number" },
      { name: "fallbackEndDate", label: "Fallback end date, YYYY-MM-DD (only without a live coupon)", type: "text" }
    ]
  },
  banner_feature: {
    name: "Promotional Banner",
    icon: "Image",
    fields: [
      { name: "title", label: "Banner Heading", type: "text" },
      { name: "description", label: "Paragraph text", type: "textarea" },
      { name: "badge1", label: "Badge 1 (Top)", type: "text" },
      { name: "badge2", label: "Badge 2 (Bottom)", type: "text" },
      { name: "image", label: "Banner Image URL", type: "image" },
      { name: "ctaText", label: "Button Label", type: "text" },
      { name: "linkType", label: "Link to", type: "select", options: [
        { label: "Product", value: "product" },
        { label: "Collection", value: "collection" }
      ]},
      { name: "productId", label: "Select Product", type: "select", options: "products", dependsOn: "linkType", visibleIf: "product" },
      { name: "collectionId", label: "Select Collection", type: "select", options: "categories", dependsOn: "linkType", visibleIf: "collection" },
      { name: "features", label: "Banner Features (Max 2)", type: "repeater", fields: [
        { name: "text", label: "Feature Text", type: "text" },
        { name: "icon", label: "Icon Name", type: "icon" }
      ]}
    ]
  },
  about_hero: {
    name: "About Hero",
    icon: "Layout",
    fields: [
      { name: "title", label: "Title", type: "text" },
      { name: "subtitle", label: "Subtitle", type: "textarea" },
      { name: "label", label: "Label", type: "text" },
      { name: "image", label: "Background Image", type: "image" },
      { name: "mobileImage", label: "Mobile Background Image", type: "image" },
      { name: "buttonText", label: "Button Text", type: "text" },
      { name: "link", label: "Button Link", type: "text" },
      { name: "slides", label: "Slides (Optional - overrides fields above)", type: "repeater", fields: [
        { name: "title", label: "Title", type: "text" },
        { name: "subtitle", label: "Subtitle", type: "textarea" },
        { name: "image", label: "Background Image", type: "image" },
        { name: "mobileImage", label: "Mobile Background Image", type: "image" },
        { name: "buttonText", label: "Button Text", type: "text" },
        { name: "link", label: "Button Link", type: "text" }
      ]},
      { name: "marqueeEnabled", label: "Enable Marquee", type: "select", options: [
        { label: "Yes", value: "true" },
        { label: "No", value: "false" }
      ]},
      { name: "marqueeItems", label: "Marquee Items", type: "repeater", fields: [
        { name: "text", label: "Item Text", type: "text" },
        { name: "icon", label: "Icon Name", type: "icon" }
      ]}
    ]
  },
  story_section: {
    name: "Story Section",
    icon: "BookOpen",
    fields: [
      { name: "title", label: "Title", type: "text" },
      { name: "label", label: "Label", type: "text" },
      { name: "description", label: "Description", type: "textarea" },
      { name: "image", label: "Side Image", type: "image" },
      { name: "features", label: "Features", type: "repeater", fields: [
        { name: "title", label: "Feature Title", type: "text" },
        { name: "desc", label: "Feature Description", type: "textarea" }
      ]}
    ]
  },
  studio_gallery: {
    name: "Studio Gallery",
    icon: "Image",
    fields: [
      { name: "title", label: "Title", type: "text" },
      { name: "label", label: "Label", type: "text" },
      { name: "images", label: "Gallery Images", type: "repeater", fields: [
        { name: "url", label: "Image URL", type: "image" }
      ]}
    ]
  },
  promise_section: {
    name: "Promise Section",
    icon: "ShieldCheck",
    fields: [
      { name: "title", label: "Title", type: "text" },
      { name: "label", label: "Label", type: "text" },
      { name: "description", label: "Description", type: "textarea" },
      { name: "image", label: "Background Image", type: "image" },
      { name: "items", label: "Promise Items", type: "repeater", fields: [
        { name: "title", label: "Item Title", type: "text" },
        { name: "desc", label: "Item Description", type: "textarea" }
      ]},
      { name: "stats", label: "Stats", type: "repeater", fields: [
        { name: "label", label: "Stat Label", type: "text" },
        { name: "value", label: "Stat Value", type: "text" }
      ]}
    ]
  },
  cta_section: {
    name: "CTA Section",
    icon: "Target",
    fields: [
      { name: "title", label: "Title", type: "text" },
      { name: "primaryBtnLabel", label: "Primary Button Label", type: "text" },
      { name: "primaryBtnLink", label: "Primary Button Link", type: "text" },
      { name: "secondaryBtnLabel", label: "Secondary Button Label", type: "text" },
      { name: "secondaryBtnLink", label: "Secondary Button Link", type: "text" }
    ]
  },
  contact_hero: {
    name: "Contact Hero",
    icon: "Layout",
    fields: [
      { name: "title", label: "Hero Title", type: "text" },
      { name: "subtitle", label: "Hero Subtitle", type: "textarea" },
      { name: "label", label: "Hero Label (Badge)", type: "text" },
      { name: "image", label: "Background Image", type: "image" },
      { name: "mobileImage", label: "Mobile Background Image", type: "image" },
      { name: "buttonText", label: "CTA Button Text", type: "text" },
      { name: "link", label: "Button Link (URL or ID)", type: "text" },
      { name: "slides", label: "Slides (Optional - overrides fields above)", type: "repeater", fields: [
        { name: "title", label: "Title", type: "text" },
        { name: "subtitle", label: "Subtitle", type: "textarea" },
        { name: "image", label: "Background Image", type: "image" },
        { name: "mobileImage", label: "Mobile Background Image", type: "image" },
        { name: "buttonText", label: "Button Text", type: "text" },
        { name: "link", label: "Button Link", type: "text" }
      ]},
      { name: "marqueeEnabled", label: "Enable Marquee", type: "select", options: [
        { label: "Yes", value: "true" },
        { label: "No", value: "false" }
      ]},
      { name: "marqueeItems", label: "Marquee Items", type: "repeater", fields: [
        { name: "text", label: "Item Text", type: "text" },
        { name: "icon", label: "Icon Name", type: "icon" }
      ]}
    ]
  },
  contact_section: {
    name: "Contact Details & Form",
    icon: "Mail",
    fields: [
      { name: "officeLabel", label: "Office Label", type: "text" },
      { name: "officeTitle", label: "Office Title", type: "text" },
      { name: "address", label: "Physical Address", type: "textarea" },
      { name: "officeHours", label: "Opening Hours (one per line)", type: "textarea" },
      { name: "bespokeFittingText", label: "Bespoke Fittings Notice", type: "textarea" },
      { name: "channels", label: "Contact Channels", type: "repeater", fields: [
        { name: "label", label: "Channel Label", type: "text" },
        { name: "value", label: "Channel Value (Email/Phone)", type: "text" }
      ]},
      { name: "socialLabel", label: "Social Label", type: "text" },
      { name: "socialLinks", label: "Social Icons", type: "repeater", fields: [
        { name: "platform", label: "Platform", type: "select", options: [
          { label: "Instagram", value: "instagram" },
          { label: "Facebook", value: "facebook" },
          { label: "Twitter / X", value: "twitter" },
          { label: "TikTok", value: "tiktok" },
          { label: "YouTube", value: "youtube" },
          { label: "LinkedIn", value: "linkedin" },
          { label: "Pinterest", value: "pinterest" },
          { label: "Snapchat", value: "snapchat" },
          { label: "WhatsApp", value: "whatsapp" }
        ]},
        { name: "url", label: "URL (full link)", type: "text" }
      ]},
      { name: "formTitle", label: "Form Heading", type: "text" },
      { name: "formSubtitle", label: "Form Subheading", type: "text" },
      { name: "subjects", label: "Form Subjects (Comma separated)", type: "text" },
      { name: "buttonText", label: "Submit Button Text", type: "text" }
    ]
  },
  signup_form: {
    name: "Sign-up form",
    icon: "Mail",
    fields: [
      { name: "formId", label: "Form (Page section forms from Email Marketing › Sign-up forms)", type: "select", options: "signup_forms" },
      { name: "maxWidth", label: "Width", type: "select", default: "640", options: [
        { label: "Narrow", value: "480" },
        { label: "Medium", value: "640" },
        { label: "Wide", value: "900" },
        { label: "Full width", value: "full" }
      ]}
    ]
  },
  rich_text: {
    name: "Rich Text Content",
    icon: "FileText",
    fields: [
      { name: "title", label: "Page Heading", type: "text" },
      { name: "content", label: "Page Content", type: "quill" }
    ]
  },

  // ─── CUSTOM JACKET SECTIONS ────────────────────────────────
  custom_jacket_hero: {
    name: "Custom Jacket Hero",
    icon: "Layout",
    fields: [
      { name: "title", label: "Hero Title", type: "text" },
      { name: "subtitle", label: "Hero Subtitle", type: "textarea" },
      { name: "label", label: "Badge Label", type: "text" },
      { name: "image", label: "Background Image", type: "image" },
      { name: "mobileImage", label: "Mobile Background Image", type: "image" },
      { name: "buttonText", label: "CTA Button Text", type: "text" },
      { name: "buttonLink", label: "CTA Button Link", type: "text" },
      { name: "breadcrumb", label: "Breadcrumb Label", type: "text" }
    ]
  },
  custom_jacket_process: {
    name: "How It Works Process",
    icon: "Layers",
    fields: [
      { name: "sectionTitle", label: "Section Title", type: "text" },
      { name: "sectionLabel", label: "Section Label", type: "text" },
      { name: "sectionDescription", label: "Section Description", type: "textarea" },
      { name: "customSteps", label: "Custom Steps (Optional)", type: "repeater", fields: [
        { name: "title", label: "Step Title", type: "text" },
        { name: "description", label: "Step Description", type: "textarea" },
        { name: "image", label: "Step Image", type: "image" }
      ]}
    ]
  },
  custom_jacket_form: {
    name: "Custom Jacket Inquiry Form",
    icon: "Mail",
    fields: [
      { name: "formTitle", label: "Form Title", type: "text" },
      { name: "formSubtitle", label: "Form Subtitle", type: "textarea" }
    ]
  },

  // ─── CORPORATE GIFTING SECTIONS ────────────────────────────
  corporate_gifting_hero: {
    name: "Corporate Gifting Hero",
    icon: "Gift",
    fields: [
      { name: "label", label: "Badge Label", type: "text" },
      { name: "title", label: "Hero Title", type: "text" },
      { name: "subtitle", label: "Hero Subtitle", type: "textarea" },
      { name: "image", label: "Background Image (optional)", type: "image" },
      { name: "primaryButtonText", label: "Primary Button Text", type: "text" },
      { name: "primaryButtonLink", label: "Primary Button Link", type: "text" },
      { name: "secondaryButtonText", label: "Secondary Button Text", type: "text" },
      { name: "secondaryButtonLink", label: "Secondary Button Link", type: "text" },
      { name: "breadcrumb", label: "Breadcrumb Label", type: "text" }
    ]
  },
  corporate_gifting_process: {
    name: "Corporate Gifting Process Steps",
    icon: "Layers",
    fields: [
      { name: "sectionLabel", label: "Section Label", type: "text" },
      { name: "sectionTitle", label: "Section Title", type: "text" },
      { name: "sectionDescription", label: "Section Description", type: "textarea" },
      { name: "steps", label: "Steps (leave empty for defaults)", type: "repeater", fields: [
        { name: "title", label: "Step Title", type: "text" },
        { name: "description", label: "Step Description", type: "textarea" },
        { name: "image", label: "Step Image", type: "image" }
      ]}
    ]
  },
  corporate_gifting_form: {
    name: "Corporate Gifting Inquiry Form",
    icon: "Mail",
    fields: [
      { name: "eyebrow", label: "Small Label Above Title", type: "text" },
      { name: "formTitle", label: "Form Title", type: "text" },
      { name: "formSubtitle", label: "Form Subtitle", type: "textarea" },
      { name: "companyTitle", label: "Step 1 Title (Company)", type: "text" },
      { name: "packTitle", label: "Step 2 Title (Pack details)", type: "text" },
      { name: "packItemsLabel", label: "Pack Items Question", type: "text" },
      { name: "brandingTitle", label: "Step 3 Title (Branding)", type: "text" },
      { name: "logoLabel", label: "Logo Upload Label", type: "text" },
      { name: "referenceTitle", label: "Step 4 Title (Reference images)", type: "text" },
      { name: "referenceDescription", label: "Reference Images Description", type: "textarea" },
      { name: "notesTitle", label: "Step 5 Title (Notes)", type: "text" },
      { name: "notesPlaceholder", label: "Notes Placeholder", type: "text" },
      { name: "submitText", label: "Submit Button Text", type: "text" },
      { name: "disclaimer", label: "Text Under Submit Button", type: "textarea" },
      { name: "successTitle", label: "Success Title", type: "text" },
      { name: "successMessage", label: "Success Message", type: "textarea" },
      { name: "minQuantity", label: "Minimum Number of Packs", type: "number", default: 10 },
      { name: "maxLogos", label: "Max Logo Files", type: "number", default: 3 },
      { name: "maxReferenceImages", label: "Max Reference Images", type: "number", default: 10 },
      { name: "packItems", label: "Pack Items (tiles customers pick from)", type: "repeater", fields: [
        { name: "label", label: "Item Name", type: "text" },
        { name: "icon", label: "Icon", type: "icon" }
      ]},
      { name: "occasions", label: "Occasion Options", type: "repeater", fields: [
        { name: "label", label: "Option", type: "text" }
      ]},
      { name: "budgets", label: "Budget Options", type: "repeater", fields: [
        { name: "label", label: "Option", type: "text" }
      ]},
      { name: "brandingStyles", label: "Branding Style Options", type: "repeater", fields: [
        { name: "label", label: "Option", type: "text" }
      ]},
      { name: "packagingOptions", label: "Packaging Options", type: "repeater", fields: [
        { name: "label", label: "Option", type: "text" }
      ]},
      { name: "leatherTypes", label: "Leather Options", type: "repeater", fields: [
        { name: "label", label: "Option", type: "text" }
      ]},
      { name: "countries", label: "Country Options", type: "repeater", fields: [
        { name: "label", label: "Option", type: "text" }
      ]},
      { name: "referenceTags", label: "Reference Image Hint Tags", type: "repeater", fields: [
        { name: "label", label: "Option", type: "text" }
      ]},
    ]
  },

  // ─── GALLERY SECTIONS ──────────────────────────────────────
  gallery_hero: {
    name: "Gallery Hero",
    icon: "Layout",
    fields: [
      { name: "title", label: "Hero Title", type: "text" },
      { name: "subtitle", label: "Hero Subtitle", type: "textarea" },
      { name: "label", label: "Badge Label", type: "text" },
      { name: "image", label: "Background Image", type: "image" },
      { name: "mobileImage", label: "Mobile Background Image", type: "image" },
      { name: "buttonText", label: "CTA Button Text", type: "text" },
      { name: "buttonLink", label: "CTA Button Link", type: "text" },
      { name: "breadcrumb", label: "Breadcrumb Label", type: "text" }
    ]
  },
  gallery_grid: {
    name: "Gallery Grid",
    icon: "Grid",
    fields: [
      { name: "sectionTitle", label: "Section Title", type: "text" },
      { name: "sectionLabel", label: "Section Label", type: "text" },
      { name: "sectionDescription", label: "Section Description", type: "textarea" },
      { name: "emptyText", label: "Empty State Text", type: "text" },
      { name: "customItems", label: "Custom Gallery Items (Optional)", type: "repeater", fields: [
        { name: "image", label: "Image", type: "image" },
        { name: "title", label: "Image Name", type: "text" },
        { name: "description", label: "Description", type: "textarea" },
        { name: "linkedProduct", label: "Linked Product", type: "select", options: "products" }
      ]}
    ]
  },

  // ─── SIZE CHART SECTIONS ────────────────────────────────────
  size_chart_hero: {
    name: "Size Chart Hero",
    icon: "Ruler",
    fields: [
      { name: "title", label: "Hero Title", type: "text" },
      { name: "subtitle", label: "Hero Subtitle", type: "textarea" },
      { name: "label", label: "Badge Label", type: "text" },
      { name: "image", label: "Background Image", type: "image" },
      { name: "mobileImage", label: "Mobile Background Image", type: "image" },
      { name: "buttonText", label: "CTA Button Text", type: "text" },
      { name: "buttonLink", label: "CTA Button Link", type: "text" },
      { name: "breadcrumb", label: "Breadcrumb Label", type: "text" }
    ]
  },
  size_chart_display: {
    name: "Size Charts Display",
    icon: "Ruler",
    fields: [
      { name: "sectionTitle", label: "Section Title", type: "text" },
      { name: "sectionLabel", label: "Section Label", type: "text" },
      { name: "sectionDescription", label: "Section Description", type: "textarea" },
      { name: "customCharts", label: "Custom Size Charts (Optional)", type: "repeater", fields: [
        { name: "title", label: "Chart Title", type: "text" },
        { name: "description", label: "Chart Description", type: "textarea" },
        { name: "image", label: "Chart Image", type: "image" }
      ]}
    ]
  },

  // ─── BLOG PAGE SECTIONS ─────────────────────────────────────
  blog_hero: {
    name: "Blog Hero",
    icon: "BookOpen",
    fields: [
      { name: "badge", label: "Badge Text (above heading)", type: "text" },
      { name: "heading", label: "Main Heading", type: "text" },
      { name: "subheading", label: "Subheading / Description", type: "textarea" },
      { name: "editionLabel", label: "Edition Label (top right)", type: "text" }
    ]
  }
};
