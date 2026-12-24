import mongoose from 'mongoose';

const ProductSchema = new mongoose.Schema({
  // Core Info
  name: { type: String, required: true },
  slug: { type: String, index: true },
  slugManuallyEdited: { type: Boolean, default: false },
  shortDescription: { type: String },
  description: { type: String }, // Long Description (Rich Text)
  status: { type: String, enum: ['Draft', 'Published'], default: 'Draft' },
  // Status before the product was trashed, so restoring puts it back (cleared on restore).
  statusBeforeTrash: { type: String, enum: ['Draft', 'Published'] },
  isFeatured: { type: Boolean, default: false },
  category: { type: String }, // Main category string (Legacy)
  categories: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }], // Multi-category support
  primaryCategory: { type: mongoose.Schema.Types.ObjectId, ref: 'Category' },
  collections: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Collection' }],
  
  // Pricing & Inventory
  price: { type: Number, required: true }, // Regular Price
  compareAtPrice: { type: Number }, // Sale Price
  sku: { type: String },
  stock: { type: Number, default: 0 },
  manageStock: { type: Boolean, default: true },
  lowStockThreshold: { type: Number, default: 2 },
  availabilityStatus: { type: String, enum: ['In Stock', 'Out of Stock', 'On Backorder'], default: 'In Stock' },

  // Google Merchant Center compatibility fields
  color: { type: String, default: '' },
  gender: { type: String, enum: ['unisex', 'male', 'female'], default: 'unisex' },
  ageGroup: { type: String, enum: ['adult', 'kids', 'toddler', 'infant', 'newborn'], default: 'adult' },

  // Media
  images: [{ type: String }], // Array of image URLs/paths
  image: { type: String }, // Legacy Main Image
  // Optional transparent PNG/WebP cut-out of the product (background removed), framed exactly like the main photo.
  // Used only by the add-to-cart "flies into the bag" animation (src/lib/flyToCart.js).
  transparentImage: { type: String, default: "" },
  
  // Advanced Variant Engine (Product Independent)
  attributes: [{
    name: String, // e.g. "Color", "Material", "Size"
    type: { type: String, enum: ['color', 'size', 'custom'], default: 'custom' },
    values: [{
      label: String, // Display label
      // Color mode determines how many color stops are used
      colorMode: { type: String, enum: ['single','dual','triple','quad'], default: 'single' },
      // Primary color (always required)
      hex: String, // For color swatches (used when swatchType === "color")
      // Optional additional colors for multi‑color swatches
      hex2: String, // 2nd color for dual/triple/quad swatches
      hex3: String, // 3rd color for triple/quad swatches
      hex4: String, // 4th color for quad swatches
      // Optional texture identifier (e.g. "leather-smooth")
      texture: String,
      image: String, // Swatch image — pattern / texture (used when swatchType === "image")
      swatchType: { type: String, enum: ['color', 'image'], default: 'color' }, // Admin-configured swatch mode
      value: String, // Actual value (e.g. "S", "M")
      variantImage: String // Image override for the product display when this option is selected
    }]
  }],
  variantCombinations: [{
    title: String, // e.g. "Black / M"
    sku: String,
    price: Number,
    compareAtPrice: Number,
    stock: Number,
    image: String
  }],

  // Dynamic Sections
  overview: String, // Replacing static Product Overview
  shippingType: { type: String, default: "Express" },
  // Customs details for international labels (src/lib/customs.js). Empty = the store's defaults in
  // Settings › Shipping › DHL Express.
  customs: {
    hsCode: { type: String, default: "" },
    description: { type: String, default: "" },
    manufacturerCountry: { type: String, default: "" }, // ISO code
    // What it's made of, for the DHL undertaking letter (src/lib/undertaking.js): material is a MATERIALS code.
    materials: { type: [{ _id: false, part: String, material: String, details: String }], default: undefined },
  },
  stats: [{
    label: String,
    value: String,
    icon: String // Lucide icon name
  }],
  narrative: {
    title: { type: String, default: "Craftsmanship Narrative" },
    content: String
  },
  specifications: [{
    label: String,
    value: String
  }],
  faqs: [{
    question: String,
    answer: String
  }],

  // SEO
  seo: {
    title: String,
    description: String,
    keywords: [String],
    focusKeyword: String,
    canonicalUrl: String,
    noIndex: { type: Boolean, default: false },
    noFollow: { type: Boolean, default: false },
    ogTitle: String,
    ogDescription: String,
    ogImage: String,
    twitterTitle: String,
    twitterDescription: String,
    twitterImage: String,
    structuredData: String // JSON-LD
  },

  // Relations
  tags: [String],
  relatedProducts: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
  upsellProducts: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],

  // Meta
  productType: { type: String, enum: ['simple', 'variable', 'gifting'], default: 'simple' },
  isDeleted: { type: Boolean, default: false, index: true },
  deletedAt: { type: Date, default: null }, // when the product was moved to trash
  rating: { type: Number, default: 0 },
  reviewCount: { type: Number, default: 0 },
  ratingBreakdown: {
    5: { type: Number, default: 0 },
    4: { type: Number, default: 0 },
    3: { type: Number, default: 0 },
    2: { type: Number, default: 0 },
    1: { type: Number, default: 0 }
  },
  type: { type: String }, // Legacy type (newArrival, etc)
  id: { type: Number }, // Legacy numeric ID
  sizeGuide: {
    enabled: { type: Boolean, default: false },
    sizeName: { type: String, default: "" }, // e.g. "Jacket Size", "Waist Size"
    chartImage: { type: String, default: "" },
    videoUrl: { type: String, default: "" },
    sizesCm: [{
      size: String,
      us: String,
      eu: String,
      chest: String,
      sleeves: String
    }],
    sizesIn: [{
      size: String,
      us: String,
      eu: String,
      chest: String,
      sleeves: String
    }],
    instructions: [{
      title: String,
      desc: String
    }]
  },
  sizeChartSource: { type: String, enum: ['category_default', 'custom', 'none'], default: 'category_default' },
  sizeChart: { type: mongoose.Schema.Types.ObjectId, ref: 'SizeChart', default: null },

  // Corporate Gifting — multi-select customizable add-on items (e.g. belt, bottle, bag),
  // each with its own price delta and a per-item logo/artwork upload on the storefront.
  corporateGifting: {
    enabled: { type: Boolean, default: false },
    minSelections: { type: Number, default: 3 },
    items: [{
      name: { type: String },
      description: { type: String, default: '' },
      image: { type: String },
      priceDelta: { type: Number, default: 0 },
      active: { type: Boolean, default: true }
    }]
  }
}, { timestamps: true });

// Ensure unique slugs
ProductSchema.index({ slug: 1 }, { unique: true, sparse: true });
ProductSchema.index({ status: 1, isDeleted: 1, createdAt: -1 });

delete mongoose.models.Product;
export default mongoose.models.Product || mongoose.model('Product', ProductSchema);
