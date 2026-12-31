"use client";

import { useState, useMemo, useEffect, useRef, useTransition } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { SlidersHorizontal, ChevronRight, X, Check, Star } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import siteData from "@/lib/data.json";
import ProductCard from "@/components/home/ProductCard";
import { trackViewItemList } from "@/lib/analytics";
import { sanitizeRichHtml } from "@/lib/sanitize";
import { useSiteData } from "@/context/SiteContext";
import { getSwatchBackground } from "@/lib/swatchRenderer";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { COMING_SOON_DEFAULT_TEXT } from "@/lib/coming-soon";
import { typedAmount } from "@/lib/displayPricing";
import { useStoreCurrency } from "@/lib/useStoreCurrency";

const ITEMS_PER_PAGE = 24;

const silentReplaceState = (newUrl) => {
  if (typeof window === "undefined") return;
  try {
    const iframe = document.createElement('iframe');
    iframe.style.display = 'none';
    document.body.appendChild(iframe);
    const nativeReplace = iframe.contentWindow.history.replaceState;
    document.body.removeChild(iframe);
    nativeReplace.call(window.history, { ...window.history.state, as: newUrl, url: newUrl }, '', newUrl);
  } catch (e) {
    window.history.replaceState({ ...window.history.state, as: newUrl, url: newUrl }, '', newUrl);
  }
};

const normalizeSize = (sizeStr) => {
  if (!sizeStr || typeof sizeStr !== 'string') return '';
  const clean = sizeStr.trim().toUpperCase().replace(/\s+/g, '');
  if (clean === 'SMALL' || clean === 'S') return 'S';
  if (clean === 'MEDIUM' || clean === 'M') return 'M';
  if (clean === 'LARGE' || clean === 'L') return 'L';
  if (clean === 'XS' || clean === 'EXTRASMALL') return 'XS';
  if (clean === 'XL' || clean === 'EXTRALARGE') return 'XL';
  if (clean === 'XXL') return '2XL';
  if (clean === 'XXXL') return '3XL';
  if (clean === 'XXXXL') return '4XL';
  return clean;
};

export default function ShopContentClient({ initialCategory = null, initialType = null, initialProducts = [], categoryData = null }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  // Price filter labels in the store currency: "$200" (USD, as before) / "Rs 56,000".
  const currency = useStoreCurrency();
  const priceText = (n) => typedAmount(n, currency);

  // Resolve from search parameters or fallback to server-passed props for SEO / SSR hydration alignment
  const categoryParam = searchParams.get("category") ?? initialCategory;
  const typeParam = searchParams.get("type") ?? initialType;

  const [products, setProducts] = useState(initialProducts);
  const [selectedCategory, setSelectedCategory] = useState(categoryParam || "");
  // On a category page (categoryData set) the server already sent every product in that category, so an empty
  // list means the category really is empty: don't show the loading skeleton or fetch the whole catalogue.
  const [loading, setLoading] = useState(initialProducts.length === 0 && !categoryData);
  const [openCategoryFaqIndex, setOpenCategoryFaqIndex] = useState(null);
  const { filters } = siteData;
  const siteContextData = useSiteData();
  const rawDbCategories = siteContextData?._dbCategories;
  const dbCategories = useMemo(() => rawDbCategories || [], [rawDbCategories]);

  const currentDbCategory = useMemo(() => {
    if (categoryData && (categoryData.slug === selectedCategory || categoryData._id === selectedCategory)) {
      return categoryData;
    }
    if (!selectedCategory) return null;
    return dbCategories.find(c =>
      c.name.toLowerCase() === selectedCategory.toLowerCase() ||
      c.slug?.toLowerCase() === selectedCategory.toLowerCase() ||
      c._id === selectedCategory
    );
  }, [selectedCategory, dbCategories, categoryData]);

  // Enforce manual scroll restoration on mount to prevent Next.js layout jumps on route mutations
  useEffect(() => {
    if (typeof window !== "undefined" && "scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
  }, []);

  // Smooth scroll to the product grid top, then fire state updates via onDone.
  // The callback fires after a delay proportional to scroll distance so the
  // viewport has moved safely up before React re-renders with fewer products.
  const scrollToGridTop = (onDone) => {
    if (typeof window === "undefined") { onDone?.(); return; }
    const el = document.getElementById("product-grid-main");
    if (!el) { onDone?.(); return; }
    const gridTop = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 120);
    const distance = Math.abs(window.scrollY - gridTop);
    if (distance < 8) {
      // Already at grid top — no scroll needed, fire immediately
      onDone?.();
      return;
    }
    window.scrollTo({ top: gridTop, behavior: "smooth" });
    // Delay proportional to distance (roughly 600px/s), capped 80–450ms
    const delay = Math.min(450, Math.max(80, distance * 0.45));
    setTimeout(() => onDone?.(), delay);
  };

  const isCategoryPage = Boolean(categoryData);
  useEffect(() => {
    if (products.length > 0 || isCategoryPage) return;
    setLoading(true);
    fetch("/api/products")
      .then(res => res.json())
      .then(data => {
        const flatProducts = data.all ? data.all : (data.newArrivals ? [...data.newArrivals, ...data.topSelling] : data);
        setProducts(flatProducts);
        setLoading(false);
      });
  }, [products.length, isCategoryPage]);

  // 1. Dynamic Categories from actual product data or dbCategories
  const allCategories = useMemo(() => {
    const cats = new Set();

    const isActiveCategory = (c) => {
      if (!c) return false;
      if (c.isDeleted === true || c.isDeleted === 'true') return false;
      if (c.status === 'Draft') return false;
      if (c.showInFilters === false || c.showInFilters === 'false') return false;
      return true;
    };

    products.forEach(p => {
      if (p.category) {
        const dbCat = dbCategories.find(dc => dc.name.toLowerCase() === p.category.toLowerCase());
        // Only show category if it exists in DB AND is active (not deleted/draft)
        if (dbCat && isActiveCategory(dbCat)) {
          cats.add(p.category);
        }
      }
      if (p.categories && Array.isArray(p.categories)) {
        p.categories.forEach(c => {
          if (c && typeof c === 'object' && c.name && isActiveCategory(c)) {
            cats.add(c.name);
          } else if (typeof c === 'string') {
            const dbCat = dbCategories.find(dc => dc._id === c || dc.slug === c);
            if (dbCat && isActiveCategory(dbCat)) cats.add(dbCat.name);
          }
        });
      }
    });

    dbCategories
      .filter(cat => cat.type === 'product' && cat.name && isActiveCategory(cat))
      .forEach(cat => cats.add(cat.name));

    return Array.from(cats);
  }, [products, dbCategories]);

  // 2. Dynamic Colors from actual products (legacy colors array + structured attributes)
  const dynamicColors = useMemo(() => {
    const colorsMap = new Map(); // name -> { label, hex, image }
    products.forEach(p => {
      if (p.colors && Array.isArray(p.colors)) {
        p.colors.forEach(c => {
          if (c && typeof c === 'string') {
            const normalized = c.trim();
            if (!colorsMap.has(normalized.toLowerCase())) {
              colorsMap.set(normalized.toLowerCase(), { label: normalized, hex: null });
            }
          }
        });
      }
      if (p.attributes && Array.isArray(p.attributes)) {
        p.attributes.forEach(attr => {
          if (attr.name && (attr.name.toLowerCase() === 'color' || attr.name.toLowerCase() === 'colors')) {
            attr.values?.forEach(v => {
              if (v.label) {
                const normalized = v.label.trim();
                if (!colorsMap.has(normalized.toLowerCase())) {
                  colorsMap.set(normalized.toLowerCase(), {
                    label: normalized,
                    hex: v.hex || null,
                    image: v.image || null,
                    colorMode: v.colorMode || "single",
                    hex2: v.hex2 || null,
                    hex3: v.hex3 || null,
                    hex4: v.hex4 || null,
                    texture: v.texture || null,
                    swatchType: v.swatchType || "color"
                  });
                } else {
                  const existing = colorsMap.get(normalized.toLowerCase());
                  if (!existing.hex && v.hex) existing.hex = v.hex;
                  if (!existing.image && v.image) existing.image = v.image;
                  if (!existing.colorMode && v.colorMode) existing.colorMode = v.colorMode;
                  if (!existing.hex2 && v.hex2) existing.hex2 = v.hex2;
                  if (!existing.hex3 && v.hex3) existing.hex3 = v.hex3;
                  if (!existing.hex4 && v.hex4) existing.hex4 = v.hex4;
                  if (!existing.texture && v.texture) existing.texture = v.texture;
                  if (!existing.swatchType && v.swatchType) existing.swatchType = v.swatchType;
                }
              }
            });
          }
        });
      }
    });
    return Array.from(colorsMap.values());
  }, [products]);

  // 3. Dynamic Sizes from actual products (legacy sizes array + structured attributes)
  const dynamicSizes = useMemo(() => {
    const sizesSet = new Set();
    products.forEach(p => {
      if (p.sizes && Array.isArray(p.sizes)) {
        p.sizes.forEach(s => {
          if (s) {
            sizesSet.add(normalizeSize(s));
          }
        });
      }
      if (p.attributes && Array.isArray(p.attributes)) {
        p.attributes.forEach(attr => {
          if (attr.name && (attr.name.toLowerCase() === 'size' || attr.name.toLowerCase() === 'sizes')) {
            attr.values?.forEach(v => {
              if (v.label) sizesSet.add(normalizeSize(v.label));
            });
          }
        });
      }
    });
    const order = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL"];
    return Array.from(sizesSet).sort((a, b) => {
      const idxA = order.indexOf(a);
      const idxB = order.indexOf(b);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.localeCompare(b);
    });
  }, [products]);

  // 4. Dynamic Product Types from actual products
  const dynamicProductTypes = useMemo(() => {
    const types = new Set();
    products.forEach(p => {
      if (p.type && typeof p.type === 'string') {
        types.add(p.type.trim());
      }
      if (p.category && typeof p.category === 'string') {
        types.add(p.category.trim());
      }
      if (p.attributes && Array.isArray(p.attributes)) {
        p.attributes.forEach(attr => {
          if (attr.name && attr.name.toLowerCase() === 'type') {
            attr.values?.forEach(v => {
              if (v.label) types.add(v.label.trim());
            });
          }
        });
      }
    });
    return Array.from(types)
      .map(t => t.charAt(0).toUpperCase() + t.slice(1))
      .filter(Boolean);
  }, [products]);

  // 5. Dynamic Custom Attributes (excluding Color, Size, Type)
  const customAttributesMap = useMemo(() => {
    const attrMap = new Map(); // attrName -> Set of values
    products.forEach(p => {
      if (p.attributes && Array.isArray(p.attributes)) {
        p.attributes.forEach(attr => {
          if (attr.name) {
            const nameLower = attr.name.toLowerCase();
            if (nameLower !== 'color' && nameLower !== 'colors' && nameLower !== 'size' && nameLower !== 'sizes' && nameLower !== 'type') {
              if (!attrMap.has(attr.name)) {
                attrMap.set(attr.name, new Set());
              }
              attr.values?.forEach(v => {
                if (v.label) attrMap.get(attr.name).add(v.label.trim());
              });
            }
          }
        });
      }
    });
    const result = [];
    attrMap.forEach((valSet, key) => {
      if (valSet.size > 0) {
        result.push({
          name: key,
          values: Array.from(valSet)
        });
      }
    });
    return result;
  }, [products]);

  // 6. Dynamic Price limits
  const priceLimits = useMemo(() => {
    if (products.length === 0) return { min: 200, max: 2000 };
    let min = Infinity;
    let max = -Infinity;
    products.forEach(p => {
      const pPrice = Number(p.price);
      if (!isNaN(pPrice)) {
        if (pPrice < min) min = pPrice;
        if (pPrice > max) max = pPrice;
      }
    });
    if (min === Infinity) return { min: 200, max: 2000 };
    return {
      min: Math.floor(min / 10) * 10,
      max: Math.ceil(max / 10) * 10
    };
  }, [products]);

  // States for filters. The price cap starts at the catalog's own top price (or the URL's priceMax), not a fixed
  // number: a fixed 2000 hid every product on the first render in a store priced in rupees.
  const initialMaxPrice = (() => {
    const urlMax = searchParams.get("priceMax");
    return urlMax !== null && !Number.isNaN(Number(urlMax)) ? Number(urlMax) : priceLimits.max;
  })();
  const [maxPrice, setMaxPrice] = useState(initialMaxPrice);
  const [minPrice, setMinPrice] = useState(0);
  const [sliderValue, setSliderValue] = useState(initialMaxPrice);
  const [selectedColors, setSelectedColors] = useState([]);
  const [selectedSizes, setSelectedSizes] = useState([]);
  const [selectedTypes, setSelectedTypes] = useState(typeParam ? [typeParam] : []);
  const [selectedCustomAttrs, setSelectedCustomAttrs] = useState({});
  const [sortBy, setSortBy] = useState("Most Popular");
  const [currentPage, setCurrentPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  // Keep states synchronized when url query params change externally (e.g. back/forward button)
  useEffect(() => {
    const cat = searchParams.get("category") ?? initialCategory;
    setSelectedCategory(cat || "");
    const typ = searchParams.get("type") ?? initialType;
    setSelectedTypes(typ ? [typ] : []);
  }, [searchParams, initialCategory, initialType]);

  // Sync price limits on product load
  useEffect(() => {
    if (products.length > 0) {
      const urlMax = searchParams.get("priceMax");
      const urlMin = searchParams.get("priceMin");
      const max = urlMax !== null && !Number.isNaN(Number(urlMax)) ? Number(urlMax) : priceLimits.max;
      setMaxPrice(max);
      setSliderValue(max);
      setMinPrice(urlMin !== null && !Number.isNaN(Number(urlMin)) ? Number(urlMin) : 0);
    }
  }, [priceLimits, products.length]);

  useEffect(() => {
    const handler = setTimeout(() => {
      setMaxPrice(sliderValue);
      setCurrentPage(1);
    }, 150);
    return () => clearTimeout(handler);
  }, [sliderValue]);

  // No reactive scroll effects needed — scrollToGridTop() is called proactively
  // before each state update that changes the product grid contents.

  // Products in the selected category, before the shopper's own filters (type, price, colour, size, search).
  // Kept separate so an empty category (Coming Soon) can be told apart from "your filters matched nothing".
  const categoryProducts = useMemo(() => {
    if (!selectedCategory) return products;
    const targetDbCat = dbCategories.find(c =>
      c.name.toLowerCase() === selectedCategory.toLowerCase() ||
      c.slug?.toLowerCase() === selectedCategory.toLowerCase() ||
      c._id === selectedCategory
    );
    return products.filter(p => {
      const pCat = p.category || '';
      const pCats = p.categories || [];
      const matchesString = pCat.toLowerCase() === selectedCategory.toLowerCase() ||
        (targetDbCat && pCat.toLowerCase() === targetDbCat.name.toLowerCase()) ||
        (targetDbCat && pCat.toLowerCase() === targetDbCat.slug?.toLowerCase());
      const matchesId = targetDbCat && pCats.some(c =>
        (typeof c === 'object' && c !== null ? c._id === targetDbCat._id : c === targetDbCat._id)
      );
      return matchesString || matchesId;
    });
  }, [products, selectedCategory, dbCategories]);

  const showComingSoon = Boolean(currentDbCategory?.showComingSoon) && !loading && categoryProducts.length === 0;

  const filteredProducts = useMemo(() => {
    let result = categoryProducts;

    // Type filter
    if (selectedTypes.length > 0) {
      result = result.filter(p => {
        const productType = p.type || p.category;
        const hasAttrType = p.attributes?.some(attr =>
          attr.name?.toLowerCase() === 'type' &&
          attr.values?.some(v => v.label && selectedTypes.some(type => v.label.toLowerCase() === type.toLowerCase()))
        );
        return selectedTypes.some(type =>
          productType?.toLowerCase().includes(type.toLowerCase())
        ) || hasAttrType;
      });
    }

    // Price filter
    result = result.filter(p => p.price <= maxPrice && p.price >= minPrice);

    // Color filter
    if (selectedColors.length > 0) {
      result = result.filter(p => {
        const hasLegacyColor = p.colors?.some(c => selectedColors.includes(c));
        const hasAttrColor = p.attributes?.some(attr =>
          (attr.name?.toLowerCase() === 'color' || attr.name?.toLowerCase() === 'colors') &&
          attr.values?.some(v => v.label && selectedColors.includes(v.label.trim()))
        );
        return hasLegacyColor || hasAttrColor;
      });
    }

    // Size filter
    if (selectedSizes.length > 0) {
      result = result.filter(p => {
        const hasLegacySize = p.sizes?.some(s => s && selectedSizes.includes(normalizeSize(s)));
        const hasAttrSize = p.attributes?.some(attr =>
          (attr.name?.toLowerCase() === 'size' || attr.name?.toLowerCase() === 'sizes') &&
          attr.values?.some(v => v.label && selectedSizes.includes(normalizeSize(v.label)))
        );
        return hasLegacySize || hasAttrSize;
      });
    }

    // Custom attributes filter
    Object.keys(selectedCustomAttrs).forEach(attrName => {
      const selectedVals = selectedCustomAttrs[attrName];
      if (selectedVals && selectedVals.length > 0) {
        result = result.filter(p =>
          p.attributes?.some(attr =>
            attr.name === attrName &&
            attr.values?.some(v => v.label && selectedVals.includes(v.label.trim()))
          )
        );
      }
    });

    // Search filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      result = result.filter(p =>
        p.name?.toLowerCase().includes(query) ||
        p.description?.toLowerCase().includes(query) ||
        p.category?.toLowerCase().includes(query)
      );
    }

    // Sorting
    switch (sortBy) {
      case "Price: Low to High":
        result = [...result].sort((a, b) => a.price - b.price);
        break;
      case "Price: High to Low":
        result = [...result].sort((a, b) => b.price - a.price);
        break;
      case "Newest":
        result = [...result].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        break;
      case "Most Popular":
        result = [...result].sort((a, b) => b.rating - a.rating);
        break;
      case "Name: A to Z":
        result = [...result].sort((a, b) => a.name?.localeCompare(b.name));
        break;
      case "Name: Z to A":
        result = [...result].sort((a, b) => b.name?.localeCompare(a.name));
        break;
      default:
        break;
    }

    return result;
  }, [categoryProducts, maxPrice, minPrice, selectedColors, selectedSizes, selectedTypes, selectedCustomAttrs, sortBy, searchQuery]);

  const totalPages = Math.ceil(filteredProducts.length / ITEMS_PER_PAGE);
  const paginatedProducts = filteredProducts.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE
  );

  // GA4 Event: view_item_list — fire when the visible product grid changes (page/filter).
  const lastListSig = useRef("");
  useEffect(() => {
    if (paginatedProducts.length === 0) return;
    const sig = paginatedProducts.map((p) => p._id || p.id).join(",");
    if (sig === lastListSig.current) return;
    lastListSig.current = sig;
    trackViewItemList(paginatedProducts, categoryData?.name || "Shop");
  }, [paginatedProducts, categoryData]);

  const goToPage = (page) => {
    scrollToGridTop(() => setCurrentPage(page));
  };

  const toggleColor = (color) => {
    scrollToGridTop(() => {
      setSelectedColors(prev => prev.includes(color) ? prev.filter(c => c !== color) : [...prev, color]);
      setCurrentPage(1);
    });
  };

  const toggleSize = (size) => {
    scrollToGridTop(() => {
      setSelectedSizes(prev => prev.includes(size) ? prev.filter(s => s !== size) : [...prev, size]);
      setCurrentPage(1);
    });
  };

  // Store-wide number of products in a category. `products` holds only the open category's items on a category page,
  // so it can't be counted for the other categories; it is the fallback when the stored count is missing.
  const countInCategory = (cat, dbCat) => {
    if (typeof dbCat?.productCount === 'number') return dbCat.productCount;
    return products.filter(p => {
      const matchesString = (p.category || '').toLowerCase() === cat.toLowerCase();
      const matchesId = dbCat && (p.categories || []).some(c =>
        (typeof c === 'object' && c !== null ? c._id === dbCat._id : c === dbCat._id)
      );
      return matchesString || matchesId;
    }).length;
  };

  const handleCategorySelect = (catName) => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => {
      setCurrentPage(1);
      const basePath = catName ? `/collections/${catName.toLowerCase()}` : '/shop';
      startTransition(() => {
        router.push(basePath, { scroll: false });
      });
    }, 300);
  };

  const toggleType = (type) => {
    scrollToGridTop(() => {
      setSelectedTypes(prev => {
        const newTypes = prev.includes(type)
          ? prev.filter(t => t !== type)
          : [...prev, type];
        const params = new URLSearchParams(window.location.search);
        if (newTypes.length === 1) {
          params.set("type", newTypes[0].toLowerCase());
        } else {
          params.delete("type");
        }
        const newUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
        silentReplaceState(newUrl);
        return newTypes;
      });
      setCurrentPage(1);
    });
  };

  const toggleCustomAttr = (attrName, value) => {
    scrollToGridTop(() => {
      setSelectedCustomAttrs(prev => {
        const current = prev[attrName] || [];
        const updated = current.includes(value)
          ? current.filter(v => v !== value)
          : [...current, value];
        const newSelections = { ...prev, [attrName]: updated };
        if (updated.length === 0) delete newSelections[attrName];
        return newSelections;
      });
      setCurrentPage(1);
    });
  };

  const resetFilters = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => {
      setSliderValue(priceLimits.max);
      setMaxPrice(priceLimits.max);
      setMinPrice(0);
      setSelectedColors([]);
      setSelectedSizes([]);
      setSelectedTypes([]);
      setSelectedCategory("");
      setSelectedCustomAttrs({});
      setSearchQuery("");
      setSortBy("Most Popular");
      setCurrentPage(1);
      startTransition(() => {
        router.push('/shop', { scroll: false });
      });
    }, 300);
  };

  const getActiveFilterCount = () => {
    let count = 0;
    if (selectedColors.length > 0) count++;
    if (selectedSizes.length > 0) count++;
    if (selectedTypes.length > 0) count++;
    if (searchQuery.trim()) count++;
    if (maxPrice < priceLimits.max) count++;
    if (minPrice > 0) count++;
    Object.keys(selectedCustomAttrs).forEach(k => {
      if (selectedCustomAttrs[k].length > 0) count++;
    });
    return count;
  };

  const renderFilterSections = (isMobile = false) => (
    <div className="space-y-10">
      {/* Search Bar */}
      <div className="pb-8 border-b border-border">
        <p className="font-bold text-[10px] sm:text-xs uppercase tracking-[0.2em] text-foreground/60 mb-4">Search</p>
        <div className="relative">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              scrollToGridTop();
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search products..."
            className="w-full px-4 py-3 text-sm border border-foreground/15 rounded-lg focus:outline-none focus:border-foreground/40 text-foreground placeholder-foreground/40 transition-all"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 hover:bg-foreground/5 rounded-full"
            >
              <X className="w-4 h-4 text-foreground/50" />
            </button>
          )}
        </div>
      </div>

      {/* Categories */}
      {allCategories.length > 0 && (
        <div className="pb-8 border-b border-border">
          <p className="font-bold text-[10px] sm:text-xs uppercase tracking-[0.2em] text-foreground/60 mb-6">Categories</p>
          <div className="flex flex-col gap-3 text-sm">
            {allCategories.map((cat) => {
              const dbCat = dbCategories.find(c => c.name.toLowerCase() === cat.toLowerCase());
              const isSelected = selectedCategory && (
                selectedCategory.toLowerCase() === cat.toLowerCase() ||
                (dbCat && selectedCategory.toLowerCase() === dbCat.slug?.toLowerCase()) ||
                (dbCat && selectedCategory === dbCat._id)
              );
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    handleCategorySelect(dbCat ? dbCat.slug : cat.toLowerCase());
                    if (isMobile) setShowFilters(false);
                  }}
                  className={`flex items-center justify-between py-1 w-full text-left transition-all ${isSelected ? "font-bold text-foreground" : "text-foreground/75 hover:text-foreground"}`}
                >
                  <span className="font-semibold uppercase tracking-wider text-[11px] sm:text-xs">{cat}</span>
                  <span className="text-foreground/50 text-[10px] sm:text-[11px]">
                    {countInCategory(cat, dbCat)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Price Range */}
      <div className="pb-8 border-b border-border">
        <p className="font-bold text-[10px] sm:text-xs uppercase tracking-[0.2em] text-foreground/60 mb-6">
          Price Range
          <span className="ml-2 text-foreground">{priceText(priceLimits.min)} - {priceText(sliderValue)}</span>
        </p>
        <input
          type="range"
          className="w-full accent-primary cursor-pointer"
          min={priceLimits.min}
          max={priceLimits.max}
          step={10}
          value={sliderValue}
          onChange={(e) => setSliderValue(parseInt(e.target.value))}
        />
        <div className="flex justify-between text-[10px] font-bold mt-3 text-foreground/50">
          <span>{priceText(priceLimits.min)}</span>
          <span className="text-foreground font-bold">{priceText(sliderValue)}</span>
          <span>{priceText(priceLimits.max)}</span>
        </div>
      </div>

      {/* Colors */}
      {dynamicColors.length > 0 && (
        <div className="pb-8 border-b border-border">
          <p className="font-bold text-[10px] sm:text-xs uppercase tracking-[0.2em] text-foreground/60 mb-6">
            Colors
            {selectedColors.length > 0 && (
              <span className="ml-2 text-foreground">({selectedColors.length})</span>
            )}
          </p>
          <div className="flex flex-wrap gap-3">
            {dynamicColors.map((colorObj) => {
              const color = colorObj.label;
              const hex = colorObj.hex;
              const image = colorObj.image;

              const colorMapFallback = {
                "Black": "#1A1A1A",
                "Brown": "#4A3B2F",
                "Tan": "#D2B48C",
                "Camel": "#C19A6B",
                "Navy": "#1B2E3C",
                "White": "#FFFFFF",
                "Gray": "#808080",
                "Red": "#8B0000",
                "Green": "#2F4F2F"
              };

              const swatchVal = {
                hex: hex || colorMapFallback[color] || color.toLowerCase(),
                colorMode: colorObj.colorMode || "single",
                hex2: colorObj.hex2,
                hex3: colorObj.hex3,
                hex4: colorObj.hex4,
                texture: colorObj.texture,
                swatchType: colorObj.swatchType || (image ? "image" : "color"),
                image: image
              };
              const swatchBg = getSwatchBackground(swatchVal);

              return (
                <button
                  key={color}
                  type="button"
                  onClick={() => toggleColor(color)}
                  className="group relative"
                  title={color}
                >
                  <div
                    className={`w-8 h-8 rounded-full border transition-all ${selectedColors.includes(color)
                      ? "ring-2 ring-primary ring-offset-2 scale-110"
                      : "border-border hover:scale-110"
                      }`}
                    style={{
                      background: swatchBg,
                      backgroundSize: 'cover'
                    }}
                  >
                    {selectedColors.includes(color) && (
                      <Check className={`w-4 h-4 m-auto ${color === 'White' || color === 'Tan' ? 'text-foreground' : 'text-background'}`} />
                    )}
                  </div>
                  <span className="absolute -bottom-5 left-1/2 -translate-x-1/2 text-[8px] font-bold text-foreground/75 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                    {color}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Sizes */}
      {dynamicSizes.length > 0 && (
        <div className="pb-8 border-b border-border">
          <p className="font-bold text-[10px] sm:text-xs uppercase tracking-[0.2em] text-foreground/60 mb-6">
            Sizes
            {selectedSizes.length > 0 && (
              <span className="ml-2 text-foreground">({selectedSizes.length})</span>
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            {dynamicSizes.map((size) => (
              <button
                key={size}
                type="button"
                onClick={() => toggleSize(size)}
                className={`px-5 py-2 rounded-lg text-[10px] font-bold uppercase transition-all border ${selectedSizes.includes(size)
                  ? "bg-foreground text-background border-foreground"
                  : "bg-transparent text-foreground/65 border-border hover:border-foreground/30 hover:text-foreground"
                  }`}
              >
                {size}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Reset Filters - Styled for High Visibility */}
      <button
        type="button"
        onClick={resetFilters}
        className="w-full mt-4 border border-foreground text-foreground hover:bg-foreground hover:text-background py-3 rounded-lg font-bold text-[10px] uppercase tracking-widest transition-all bg-transparent active:scale-98"
      >
        Clear All Filters
        {getActiveFilterCount() > 0 && (
          <span className="ml-2 bg-foreground text-background px-2.5 py-0.5 rounded-full text-[9px] font-bold">
            {getActiveFilterCount()}
          </span>
        )}
      </button>
    </div>
  );

  return (
    <div className="bg-white min-h-screen">
      <div className="container mx-auto px-2 sm:px-4 md:px-8 py-4 md:py-8">
        {currentDbCategory && currentDbCategory.banner ? (
          <>
            <div className="relative w-full h-[280px] sm:h-[340px] md:h-[400px] mb-12 overflow-hidden rounded-[var(--radius,16px)] group">
              {currentDbCategory.mobileBanner ? (
                <>
                  <div className="block md:hidden absolute inset-0">
                    <img
                      src={currentDbCategory.mobileBanner}
                      alt={currentDbCategory.name}
                      className="w-full h-full object-cover object-center transition-transform duration-700 group-hover:scale-105"
                    />
                  </div>
                  <div className="hidden md:block absolute inset-0">
                    <img
                      src={currentDbCategory.banner}
                      alt={currentDbCategory.name}
                      className="w-full h-full object-cover object-center transition-transform duration-700 group-hover:scale-105"
                    />
                  </div>
                </>
              ) : (
                <img
                  src={currentDbCategory.banner}
                  alt={currentDbCategory.name}
                  className="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-700 group-hover:scale-105"
                />
              )}
              {Boolean(currentDbCategory.showBannerOverlay) && (
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/50 to-black/20" />
              )}

              {/* Banner content — all at bottom */}
              <div className="absolute inset-0 flex flex-col justify-end p-8 md:p-12 text-white z-10 [text-shadow:_0_1px_6px_rgb(0_0_0_/_60%)]">
                {/* Breadcrumbs — above category name */}
                <div className="flex items-center gap-2 text-white/60 text-[9px] font-bold uppercase tracking-widest mb-3">
                  <Link href="/" className="hover:text-white transition-colors">Home</Link>
                  <ChevronRight className="w-3 h-3 text-white/45" />
                  <span className="text-white/95">{currentDbCategory.name}</span>
                </div>

                {/* Category name */}
                <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-bold heading-font tracking-tighter leading-none text-white mb-3">
                  {currentDbCategory.name}
                </h1>

                {/* Short description */}
                {currentDbCategory.description && (
                  <p className="text-sm lg:text-[15px] text-white/80 font-medium max-w-2xl leading-relaxed">
                    {currentDbCategory.description}
                  </p>
                )}
              </div>
            </div>

            {/* Sort bar — product count left, sort+filter right */}
            <div className="flex flex-wrap items-center justify-between gap-3 mb-8 border-b border-border pb-6">
              <span className="text-[13px] font-bold text-foreground/80 uppercase tracking-widest">
                {filteredProducts.length} {filteredProducts.length === 1 ? 'Product' : 'Products'}
              </span>
              <div className="flex items-center gap-3 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-foreground/40 uppercase tracking-widest hidden sm:inline">Sort by:</span>
                  <ThemedSelect
                    value={sortBy}
                    onChange={(e) => { scrollToGridTop(); setSortBy(e.target.value); setCurrentPage(1); }}
                    className="font-bold text-xs bg-transparent focus:outline-none cursor-pointer uppercase text-foreground max-w-[130px] sm:max-w-none"
                  >
                    <option>Most Popular</option>
                    <option>Newest</option>
                    <option>Price: Low to High</option>
                    <option>Price: High to Low</option>
                    <option>Name: A to Z</option>
                    <option>Name: Z to A</option>
                  </ThemedSelect>
                </div>
                <button
                  type="button"
                  onClick={() => setShowFilters(true)}
                  className="lg:hidden flex items-center gap-2 px-4 py-2.5 bg-foreground text-background rounded-full text-[10px] font-bold uppercase tracking-widest active:scale-95 transition-transform relative hover:bg-foreground/90 whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Filter
                  {getActiveFilterCount() > 0 && (
                    <span className="absolute -top-1 -right-1 bg-red-500 text-white w-5 h-5 rounded-full text-[8px] flex items-center justify-center">
                      {getActiveFilterCount()}
                    </span>
                  )}
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-col md:flex-row md:items-end justify-between mb-12 gap-8">
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-foreground/50 text-[9px] font-bold uppercase tracking-widest">
                <Link href="/" className="hover:text-foreground transition-colors">Home</Link>
                <ChevronRight className="w-3.5 h-3.5 text-foreground/45" />
                {selectedCategory ? (
                  <span className="text-foreground/90">
                    {currentDbCategory ? currentDbCategory.name : selectedCategory}
                  </span>
                ) : (
                  <span className="text-foreground/90">Shop</span>
                )}
              </div>
              <h1 className="text-[22px] md:text-[30px] font-bold heading-font tracking-tighter leading-none text-foreground">
                {selectedCategory
                  ? (currentDbCategory ? currentDbCategory.name : selectedCategory)
                  : (selectedTypes[0] || "Shop All")
                }
              </h1>
              <p className="text-sm text-foreground/60 font-medium">
                {filteredProducts.length} {filteredProducts.length === 1 ? 'product' : 'products'} found
                {getActiveFilterCount() > 0 && ` • ${getActiveFilterCount()} active filter${getActiveFilterCount() > 1 ? 's' : ''}`}
              </p>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-border md:border-none pt-6 md:pt-0 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold text-foreground/40 uppercase tracking-widest hidden sm:inline">Sort by:</span>
                <ThemedSelect
                  value={sortBy}
                  onChange={(e) => { scrollToGridTop(); setSortBy(e.target.value); setCurrentPage(1); }}
                  className="font-bold text-xs bg-transparent focus:outline-none cursor-pointer uppercase text-foreground max-w-[130px] sm:max-w-none"
                >
                  <option>Most Popular</option>
                  <option>Newest</option>
                  <option>Price: Low to High</option>
                  <option>Price: High to Low</option>
                  <option>Name: A to Z</option>
                  <option>Name: Z to A</option>
                </ThemedSelect>
              </div>
              <button
                type="button"
                onClick={() => setShowFilters(true)}
                className="lg:hidden flex items-center gap-2 px-4 py-2.5 bg-foreground text-background rounded-full text-[10px] font-bold uppercase tracking-widest active:scale-95 transition-transform relative hover:bg-foreground/90 whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Filter
                {getActiveFilterCount() > 0 && (
                  <span className="absolute -top-1 -right-1 bg-red-500 text-white w-5 h-5 rounded-full text-[8px] flex items-center justify-center animate-pulse">
                    {getActiveFilterCount()}
                  </span>
                )}
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-col lg:grid lg:grid-cols-12 gap-16">
          <aside className="hidden lg:block lg:col-span-3 h-fit sticky top-32">
            <h2 className="sr-only">Filters</h2>
            {renderFilterSections(false)}
          </aside>

          <div id="product-grid-main" className="lg:col-span-9 min-h-[60vh]">
            <h2 className="sr-only">Collections</h2>
            {loading ? (
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-10">
                {[1, 2, 3, 4, 5, 6].map(i => (
                  <div key={i} className="aspect-[3/4] bg-gray-100 animate-pulse rounded-2xl" />
                ))}
              </div>
            ) : paginatedProducts.length > 0 ? (
              <>
                <div className="grid grid-cols-2 md:grid-cols-2 xl:grid-cols-3 gap-y-12 gap-x-6 md:gap-x-10">
                  {paginatedProducts.map((product) => (
                    <ProductCard key={product.id || product._id} product={product} />
                  ))}
                </div>
              </>
            ) : showComingSoon ? (
              <div role="status" className="flex flex-col items-center justify-center text-center px-6 py-32 md:py-40 border border-border rounded-3xl bg-foreground/[0.03]">
                <span className="mb-6 inline-flex items-center px-4 py-1.5 rounded-full bg-foreground text-background text-[10px] font-bold uppercase tracking-widest">
                  {currentDbCategory?.name}
                </span>
                <p className="text-3xl md:text-5xl font-bold heading-font uppercase mb-5 text-foreground">Coming Soon</p>
                <p className="max-w-md text-sm md:text-base text-foreground/70 leading-relaxed mb-10 whitespace-pre-line">
                  {currentDbCategory?.comingSoonText?.trim() || COMING_SOON_DEFAULT_TEXT}
                </p>
                <Link
                  href="/shop"
                  className="px-8 py-3 bg-foreground text-background rounded-full text-[10px] font-bold uppercase tracking-widest hover:bg-foreground/90 transition-colors"
                >
                  Browse All Products
                </Link>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-40 border border-dashed border-border rounded-3xl">
                <p className="text-2xl font-bold heading-font uppercase mb-4 text-foreground">No products found</p>
                <p className="text-sm text-foreground/60 mb-8">Try adjusting your filters or search terms</p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="px-8 py-3 bg-foreground text-background rounded-full text-[10px] font-bold uppercase tracking-widest hover:bg-foreground/90 transition-colors"
                >
                  Clear All Filters
                </button>
              </div>
            )}

            {totalPages > 1 && (
              <div className="mt-20 flex items-center justify-center gap-12 border-t border-border pt-12">
                <button
                  type="button"
                  onClick={() => goToPage(Math.max(1, currentPage - 1))}
                  disabled={currentPage === 1}
                  className={`text-[10px] font-bold uppercase tracking-widest transition-all ${currentPage === 1 ? "opacity-10 cursor-not-allowed" : "text-foreground hover:text-foreground/75"
                    }`}
                >
                  Prev
                </button>
                <div className="flex gap-4">
                  {[...Array(totalPages)].map((_, i) => (
                    <button
                      key={i + 1}
                      type="button"
                      onClick={() => goToPage(i + 1)}
                      className={`w-8 h-8 text-sm font-bold transition-all rounded-full ${currentPage === i + 1
                        ? "bg-foreground text-background"
                        : "text-foreground/50 hover:text-foreground hover:bg-foreground/10"
                        }`}
                    >
                      {i + 1}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => goToPage(Math.min(totalPages, currentPage + 1))}
                  disabled={currentPage === totalPages}
                  className={`text-[10px] font-bold uppercase tracking-widest transition-all ${currentPage === totalPages ? "opacity-10 cursor-not-allowed" : "text-foreground hover:text-foreground/75"
                    }`}
                >
                  Next
                </button>
              </div>
            )}

          </div>
        </div>

        {/* Category Full Description (content) */}
        {currentDbCategory && currentDbCategory.content && (
          <div className="mt-16 border-t border-border pt-12 editorial-content-rich w-full max-w-none">
            <div dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(currentDbCategory.content).replace(/<a\s+([^>]*href=["']([^"']*)["'][^>]*)>/gi, (m, b) => /rel=["']([^"']*)["']/i.test(b) ? m.replace(/rel=["']([^"']*)["']/gi, (rm, rv) => { const c = rv.replace(/\bnofollow\b/gi, '').replace(/\bnoindex\b/gi, '').replace(/\s+/g, ' ').trim(); return c ? `rel="${c}"` : ''; }) : m) }} />
          </div>
        )}

        {/* Dynamic Category FAQs */}
        {currentDbCategory && currentDbCategory.faqs && Array.isArray(currentDbCategory.faqs) && currentDbCategory.faqs.length > 0 && (
          <div className="mt-16 border-t border-border pt-12">
            <div className="w-full">
              <div className="text-left mb-8">
                <span className="text-[9px] font-bold uppercase tracking-[0.3em] text-neutral-400 block mb-2">Q&A Session</span>
                <h2 className="text-lg md:text-xl font-bold heading-font tracking-tight text-foreground uppercase">
                  Frequently Asked Questions
                </h2>
              </div>
              <div className="divide-y divide-border border-t border-b border-border">
                {currentDbCategory.faqs.map((faq, idx) => {
                  const isOpen = openCategoryFaqIndex === idx;
                  return (
                    <div 
                      key={idx} 
                      className="py-1 transition-all duration-300"
                    >
                      <button
                        type="button"
                        onClick={() => setOpenCategoryFaqIndex(isOpen ? null : idx)}
                        className="w-full flex items-center justify-between text-left py-4.5 hover:opacity-75 transition-opacity"
                        aria-expanded={isOpen}
                      >
                        <h3 className="text-[13px] sm:text-sm font-semibold text-foreground tracking-wide leading-snug pr-4">
                          {faq.question}
                        </h3>
                        <span className={`text-base font-light text-neutral-400 transform transition-transform duration-300 ${isOpen ? 'rotate-45' : ''}`}>
                          +
                        </span>
                      </button>
                      <AnimatePresence initial={false}>
                        {isOpen && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.25, ease: "easeInOut" }}
                          >
                            <div className="pb-5 pt-2 text-[13px] sm:text-[14px] text-foreground/80 leading-relaxed font-normal">
                              {faq.answer}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Filter Drawer */}
      <AnimatePresence>
        {showFilters && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowFilters(false)}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] lg:hidden"
            />
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 30, stiffness: 300 }}
              className="fixed right-0 top-0 bottom-0 w-[85vw] max-w-sm bg-background z-[110] lg:hidden flex flex-col shadow-2xl"
            >
              <div className="p-6 flex items-center justify-between border-b border-border">
                <div>
                  <p className="text-lg sm:text-xl font-bold heading-font uppercase text-foreground">Filters</p>
                  {getActiveFilterCount() > 0 && (
                    <p className="text-xs text-foreground/60 mt-1">{getActiveFilterCount()} active</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowFilters(false)}
                  className="p-2 hover:bg-foreground/10 rounded-full transition-colors"
                >
                  <X className="w-6 h-6 text-foreground" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-6 scrollbar-hide">
                {renderFilterSections(true)}
              </div>
              <div className="p-6 border-t border-border flex gap-4 bg-background">
                <button
                  type="button"
                  onClick={resetFilters}
                  className="flex-1 text-foreground/70 hover:text-foreground py-4 rounded-xl font-bold text-[10px] uppercase tracking-widest border border-border hover:border-foreground/30 transition-all bg-transparent"
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={() => setShowFilters(false)}
                  className="flex-1 bg-foreground text-background py-4 rounded-xl font-bold text-[10px] uppercase tracking-widest shadow-xl hover:bg-foreground/90 transition-colors"
                >
                  Apply Filters
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
