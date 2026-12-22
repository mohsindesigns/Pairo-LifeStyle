"use client";

import { useState, useMemo, useEffect, useRef, useTransition } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { SlidersHorizontal, ChevronRight, X, Plus } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import siteData from "@/lib/data.json";
import ProductCard from "@/components/home/ProductCard";
import { trackViewItemList } from "@/lib/analytics";
import { sanitizeRichHtml } from "@/lib/sanitize";
import { useSiteData } from "@/context/SiteContext";
import { getSwatchBackground } from "@/lib/swatchRenderer";
import FilterDrawer, { FilterGroup } from "@/components/storefront/collection/FilterDrawer";
import SortMenu from "@/components/storefront/collection/SortMenu";
import { COMING_SOON_DEFAULT_TEXT } from "@/lib/coming-soon";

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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading flag for the catalogue fetch started here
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

  // States for filters
  const [maxPrice, setMaxPrice] = useState(2000);
  const [minPrice, setMinPrice] = useState(0);
  const [sliderValue, setSliderValue] = useState(2000);
  const [selectedColors, setSelectedColors] = useState([]);
  const [selectedSizes, setSelectedSizes] = useState([]);
  const [selectedTypes, setSelectedTypes] = useState(typeParam ? [typeParam] : []);
  const [selectedCustomAttrs, setSelectedCustomAttrs] = useState({});
  const [sortBy, setSortBy] = useState("Most Popular");
  const [currentPage, setCurrentPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  // Until the site header publishes --pl-header-offset, measure the sticky <header>
  // so the toolbar sticks just under it instead of behind it.
  const [headerHeight, setHeaderHeight] = useState(0);
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return undefined;
    let ro;
    const attach = (header) => {
      ro = new ResizeObserver(() => {
        const pos = getComputedStyle(header).position;
        setHeaderHeight(pos === "sticky" || pos === "fixed" ? header.getBoundingClientRect().height : 0);
      });
      ro.observe(header);
    };
    const found = document.querySelector("header");
    if (found) {
      attach(found);
      return () => ro.disconnect();
    }
    // The site header can mount after this component; wait for it.
    const mo = new MutationObserver(() => {
      const header = document.querySelector("header");
      if (!header) return;
      mo.disconnect();
      attach(header);
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      ro?.disconnect();
    };
  }, []);
  const [searchQuery, setSearchQuery] = useState("");

  // Keep states synchronized when url query params change externally (e.g. back/forward button)
  useEffect(() => {
    const cat = searchParams.get("category") ?? initialCategory;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mirrors the URL (back/forward) into the filters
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
      // eslint-disable-next-line react-hooks/set-state-in-effect -- price range follows the loaded products and the URL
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
  // "Load more": every page up to the current one stays on screen (analytics above still reports one page at a time).
  const visibleProducts = filteredProducts.slice(0, currentPage * ITEMS_PER_PAGE);

  // GA4 Event: view_item_list — fire when the visible product grid changes (page/filter).
  const lastListSig = useRef("");
  useEffect(() => {
    if (paginatedProducts.length === 0) return;
    const sig = paginatedProducts.map((p) => p._id || p.id).join(",");
    if (sig === lastListSig.current) return;
    lastListSig.current = sig;
    trackViewItemList(paginatedProducts, categoryData?.name || "Shop");
  }, [paginatedProducts, categoryData]);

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

  const SORT_OPTIONS = ["Most Popular", "Newest", "Price: Low to High", "Price: High to Low", "Name: A to Z", "Name: Z to A"];
  const activeCount = getActiveFilterCount();
  const categoryName = currentDbCategory ? currentDbCategory.name : selectedCategory;
  const pageTitle = selectedCategory ? categoryName : (selectedTypes[0] || "Shop all");
  // The big photo band is kept for the top-level collections (one-word slugs: men, women); others get a quiet header.
  const featuredBanner = Boolean(currentDbCategory?.banner && /^[a-z]+$/i.test(currentDbCategory.slug || ""));
  const visibleCount = visibleProducts.length;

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

  // Categories with at least one product (empty ones are left out of the filter).
  const categoryCounts = allCategories
    .map((cat) => {
      const dbCat = dbCategories.find(c => c.name.toLowerCase() === cat.toLowerCase());
      return { cat, dbCat, count: countInCategory(cat, dbCat) };
    })
    .filter((c) => c.count > 0);

  const renderFilterSections = () => (
    <div>
      <FilterGroup title="Search">
        <div className="relative">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search this collection"
            aria-label="Search products"
            className="pl-input pr-11"
          />
          {searchQuery && (
            <button type="button" onClick={() => setSearchQuery("")} aria-label="Clear search" className="absolute right-1 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center text-stone hover:text-ink">
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          )}
        </div>
      </FilterGroup>

      {categoryCounts.length > 0 && (
        <FilterGroup title="Category">
          <ul className="flex flex-col">
            {categoryCounts.map(({ cat, dbCat, count }) => {
              const isSelected = selectedCategory && (
                selectedCategory.toLowerCase() === cat.toLowerCase() ||
                (dbCat && selectedCategory.toLowerCase() === dbCat.slug?.toLowerCase()) ||
                (dbCat && selectedCategory === dbCat._id)
              );
              return (
                <li key={cat}>
                  <button
                    type="button"
                    onClick={() => {
                      handleCategorySelect(dbCat ? dbCat.slug : cat.toLowerCase());
                      setShowFilters(false);
                    }}
                    aria-current={isSelected ? "page" : undefined}
                    className={`flex w-full items-center justify-between py-2 text-left font-[family-name:var(--font-ui)] text-[14px] transition-colors ${isSelected ? "text-ink font-medium" : "text-ink-soft hover:text-ink"}`}
                  >
                    <span className={isSelected ? "underline underline-offset-4 decoration-sand" : ""}>{cat}</span>
                    <span className="text-[12px] text-stone">{count}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </FilterGroup>
      )}

      <FilterGroup title="Price" note={`$${minPrice || priceLimits.min} – $${sliderValue}`}>
        <input
          type="range"
          className="w-full cursor-pointer accent-[#16120f]"
          min={priceLimits.min}
          max={priceLimits.max}
          step={10}
          value={sliderValue}
          aria-label="Highest price"
          onChange={(e) => setSliderValue(parseInt(e.target.value))}
        />
        <div className="mt-2 flex justify-between font-[family-name:var(--font-ui)] text-[12px] text-stone">
          <span>${priceLimits.min}</span>
          <span>${priceLimits.max}</span>
        </div>
      </FilterGroup>

      {dynamicColors.length > 0 && (
        <FilterGroup title="Colour" note={selectedColors.length > 0 ? `(${selectedColors.length})` : null}>
          <div className="flex flex-wrap gap-x-4 gap-y-3">
            {dynamicColors.map((colorObj) => {
              const color = colorObj.label;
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
              const swatchBg = getSwatchBackground({
                hex: colorObj.hex || colorMapFallback[color] || color.toLowerCase(),
                colorMode: colorObj.colorMode || "single",
                hex2: colorObj.hex2,
                hex3: colorObj.hex3,
                hex4: colorObj.hex4,
                texture: colorObj.texture,
                swatchType: colorObj.swatchType || (colorObj.image ? "image" : "color"),
                image: colorObj.image
              });
              const on = selectedColors.includes(color);
              return (
                <button key={color} type="button" onClick={() => toggleColor(color)} aria-pressed={on} className="flex items-center gap-2.5 py-1 font-[family-name:var(--font-ui)] text-[13px] text-ink-soft hover:text-ink">
                  <span className={`h-6 w-6 rounded-full border border-line ${on ? "ring-1 ring-ink ring-offset-2 ring-offset-paper" : ""}`} style={{ background: swatchBg, backgroundSize: "cover" }} aria-hidden="true" />
                  <span className={on ? "text-ink font-medium" : ""}>{color}</span>
                </button>
              );
            })}
          </div>
        </FilterGroup>
      )}

      {dynamicSizes.length > 0 && (
        <FilterGroup title="Size" note={selectedSizes.length > 0 ? `(${selectedSizes.length})` : null}>
          <div className="grid grid-cols-4 gap-2">
            {dynamicSizes.map((size) => {
              const on = selectedSizes.includes(size);
              return (
                <button
                  key={size}
                  type="button"
                  onClick={() => toggleSize(size)}
                  aria-pressed={on}
                  className={`h-11 border font-[family-name:var(--font-ui)] text-[12px] font-medium uppercase tracking-[0.08em] transition-colors ${on ? "bg-ink text-paper border-ink" : "border-line text-ink hover:border-ink"}`}
                >
                  {size}
                </button>
              );
            })}
          </div>
        </FilterGroup>
      )}
    </div>
  );

  const descriptionText = currentDbCategory?.description?.trim();

  return (
    <div className="bg-paper min-h-screen text-ink">
      {/* ── Header ── */}
      {featuredBanner ? (
        <section className="relative h-[56vh] min-h-[380px] max-h-[640px] w-full overflow-hidden bg-ink">
          {currentDbCategory.mobileBanner ? (
            <>
              <img src={currentDbCategory.mobileBanner} alt="" className="md:hidden absolute inset-0 h-full w-full object-cover" />
              <img src={currentDbCategory.banner} alt="" className="hidden md:block absolute inset-0 h-full w-full object-cover" />
            </>
          ) : (
            <img src={currentDbCategory.banner} alt="" className="absolute inset-0 h-full w-full object-cover" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-ink/80 via-ink/25 to-transparent" aria-hidden="true" />
          <div className="pl-container relative flex h-full flex-col justify-end pb-10 md:pb-14 text-paper">
            <nav aria-label="Breadcrumb" className="mb-5 flex items-center gap-2 font-[family-name:var(--font-ui)] text-[12px] text-paper/70">
              <Link href="/" className="hover:text-paper transition-colors">Home</Link>
              <ChevronRight className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
              <span className="text-paper">{categoryName}</span>
            </nav>
            <h1 className="pl-display-xl">{pageTitle}</h1>
            {descriptionText && (
              <CollectionDescription text={descriptionText} tone="light" />
            )}
          </div>
        </section>
      ) : (
        <section className="pl-container pt-10 md:pt-16 pb-8 md:pb-12">
          <nav aria-label="Breadcrumb" className="mb-6 flex items-center gap-2 font-[family-name:var(--font-ui)] text-[12px] text-stone">
            <Link href="/" className="hover:text-ink transition-colors">Home</Link>
            <ChevronRight className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
            {selectedCategory ? (
              <>
                <Link href="/collections" className="hover:text-ink transition-colors">Collections</Link>
                <ChevronRight className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                <span className="text-ink">{categoryName}</span>
              </>
            ) : (
              <span className="text-ink">Shop</span>
            )}
          </nav>
          <h1 className="pl-display-l text-ink">{pageTitle}</h1>
          {descriptionText && <CollectionDescription text={descriptionText} />}
        </section>
      )}

      {/* ── Toolbar, sticky under the site header ── */}
      <div className="sticky z-30 border-y border-line bg-paper/95 backdrop-blur" style={{ top: `var(--pl-header-offset, ${headerHeight}px)` }}>
        <div className="pl-container flex h-14 items-center justify-between gap-4">
          <div className="flex items-center gap-5 min-w-0">
            <button
              type="button"
              onClick={() => setShowFilters(true)}
              className="flex h-11 items-center gap-2.5 font-[family-name:var(--font-ui)] text-[12px] font-medium uppercase tracking-[0.14em] text-ink"
            >
              <SlidersHorizontal className="h-4 w-4" strokeWidth={1.5} />
              Filter
              {activeCount > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center bg-ink px-1.5 text-[10px] tracking-normal text-paper">{activeCount}</span>
              )}
            </button>
            {activeCount > 0 && (
              <button type="button" onClick={resetFilters} className="hidden sm:inline font-[family-name:var(--font-ui)] text-[12px] text-stone underline underline-offset-4 decoration-sand hover:text-ink">
                Clear
              </button>
            )}
          </div>
          <p className="hidden md:block font-[family-name:var(--font-ui)] text-[12px] uppercase tracking-[0.14em] text-stone" aria-live="polite">
            {filteredProducts.length} {filteredProducts.length === 1 ? "product" : "products"}
          </p>
          <SortMenu
            value={sortBy}
            options={SORT_OPTIONS}
            onChange={(v) => { scrollToGridTop(); setSortBy(v); setCurrentPage(1); }}
          />
        </div>
      </div>

      {/* ── Grid ── */}
      <div id="product-grid-main" className="pl-container pt-8 md:pt-12 pb-16 md:pb-24 min-h-[60vh]">
        <h2 className="sr-only">Products</h2>
        <p className="md:hidden mb-6 font-[family-name:var(--font-ui)] text-[12px] uppercase tracking-[0.14em] text-stone">
          {filteredProducts.length} {filteredProducts.length === 1 ? "product" : "products"}
        </p>
        {loading ? (
          <div className="grid grid-cols-2 lg:grid-cols-3 min-[1440px]:grid-cols-4 gap-x-4 md:gap-x-6 gap-y-10 md:gap-y-14">
            {[1, 2, 3, 4, 5, 6].map(i => (
              <div key={i}>
                <div className="aspect-[4/5] bg-bone animate-pulse" />
                <div className="mt-4 h-3 w-3/4 bg-bone animate-pulse" />
                <div className="mt-2 h-3 w-1/3 bg-bone animate-pulse" />
              </div>
            ))}
          </div>
        ) : visibleProducts.length > 0 ? (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-3 min-[1440px]:grid-cols-4 gap-x-4 md:gap-x-6 gap-y-10 md:gap-y-14">
              {visibleProducts.map((product) => (
                <ProductCard key={product.id || product._id} product={product} listName={categoryData?.name || "Shop"} />
              ))}
            </div>
            <div className="mt-16 md:mt-20 flex flex-col items-center gap-5">
              <p className="font-[family-name:var(--font-ui)] text-[12px] uppercase tracking-[0.14em] text-stone">
                Showing {visibleCount} of {filteredProducts.length}
              </p>
              <div className="h-px w-48 bg-line" aria-hidden="true">
                <div className="h-px bg-ink transition-[width] duration-500" style={{ width: `${Math.round((visibleCount / Math.max(1, filteredProducts.length)) * 100)}%` }} />
              </div>
              {currentPage < totalPages && (
                <button type="button" onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} className="pl-btn pl-btn-secondary mt-2">
                  Load more
                </button>
              )}
            </div>
          </>
        ) : showComingSoon ? (
          <div role="status" className="flex flex-col items-center justify-center text-center px-6 py-28 md:py-36 bg-bone">
            <p className="pl-eyebrow mb-5">{currentDbCategory?.name}</p>
            <p className="pl-display-l mb-5 text-ink">Coming soon</p>
            <p className="pl-body max-w-md mb-10 whitespace-pre-line">
              {currentDbCategory?.comingSoonText?.trim() || COMING_SOON_DEFAULT_TEXT}
            </p>
            <Link href="/shop" className="pl-btn pl-btn-primary">Browse all products</Link>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center text-center py-28 md:py-36 border border-line">
            <p className="pl-display-m mb-4 text-ink">Nothing matches</p>
            <p className="pl-body mb-8">Try fewer filters or another search.</p>
            <button type="button" onClick={resetFilters} className="pl-btn pl-btn-secondary">Clear all filters</button>
          </div>
        )}
      </div>

      {/* ── About the collection (category content) ── */}
      {currentDbCategory && currentDbCategory.content && (
        <section className="border-t border-line">
          <div className="pl-container py-16 md:py-24 grid gap-8 md:grid-cols-12">
            <div className="md:col-span-4">
              <p className="pl-eyebrow mb-4">The collection</p>
              <h2 className="pl-display-m text-ink">About {currentDbCategory.name}</h2>
            </div>
            <div className="md:col-span-8">
              <div className="pl-prose" dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(currentDbCategory.content).replace(/<a\s+([^>]*href=["']([^"']*)["'][^>]*)>/gi, (m, b) => /rel=["']([^"']*)["']/i.test(b) ? m.replace(/rel=["']([^"']*)["']/gi, (rm, rv) => { const c = rv.replace(/\bnofollow\b/gi, '').replace(/\bnoindex\b/gi, '').replace(/\s+/g, ' ').trim(); return c ? `rel="${c}"` : ''; }) : m) }} />
            </div>
          </div>
        </section>
      )}

      {/* ── Category FAQs ── */}
      {currentDbCategory && Array.isArray(currentDbCategory.faqs) && currentDbCategory.faqs.length > 0 && (
        <section className="border-t border-line bg-bone">
          <div className="pl-container py-16 md:py-24 grid gap-8 md:grid-cols-12">
            <div className="md:col-span-4">
              <p className="pl-eyebrow mb-4">Questions</p>
              <h2 className="pl-display-m text-ink">Frequently asked</h2>
            </div>
            <div className="md:col-span-8 border-t border-ink/15">
              {currentDbCategory.faqs.map((faq, idx) => {
                const isOpen = openCategoryFaqIndex === idx;
                return (
                  <div key={idx} className="border-b border-ink/15">
                    <button
                      type="button"
                      onClick={() => setOpenCategoryFaqIndex(isOpen ? null : idx)}
                      className="flex w-full items-center justify-between gap-6 py-5 md:py-6 text-left"
                      aria-expanded={isOpen}
                    >
                      <h3 className="font-[family-name:var(--font-ui)] text-[15px] md:text-[16px] font-medium leading-snug text-ink">{faq.question}</h3>
                      <Plus className={`h-4 w-4 shrink-0 text-ink transition-transform duration-300 ${isOpen ? "rotate-45" : ""}`} strokeWidth={1.5} />
                    </button>
                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                          className="overflow-hidden"
                        >
                          <p className="pl-prose pb-6">{faq.answer}</p>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      <FilterDrawer
        open={showFilters}
        onClose={() => setShowFilters(false)}
        activeCount={activeCount}
        resultCount={filteredProducts.length}
        onClear={resetFilters}
      >
        {renderFilterSections()}
      </FilterDrawer>
    </div>
  );
}

/** The collection's one-paragraph description: two lines, then "Read more". */
function CollectionDescription({ text, tone = "dark" }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 160;
  const light = tone === "light";
  return (
    <div className="mt-5 max-w-2xl">
      <p className={`font-[family-name:var(--font-ui)] text-[15px] leading-relaxed ${light ? "text-paper/85" : "text-ink-soft"} ${!open && long ? "line-clamp-2" : ""}`}>{text}</p>
      {long && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className={`mt-2 font-[family-name:var(--font-ui)] text-[12px] font-medium uppercase tracking-[0.14em] underline underline-offset-4 ${light ? "text-paper decoration-paper/40" : "text-ink decoration-sand"}`}
        >
          {open ? "Read less" : "Read more"}
        </button>
      )}
    </div>
  );
}
