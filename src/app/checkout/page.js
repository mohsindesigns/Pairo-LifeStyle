"use client";

import { useState, useEffect, useCallback, useMemo, useRef, useId } from "react";
import Link from "next/link";
import { CreditCard, Truck, ShieldCheck, ArrowRight, Loader2, ChevronDown, Search, Lock } from "lucide-react";
import { Elements } from "@stripe/react-stripe-js";
import { useCart, getCartItemKey } from "@/context/CartContext";
import { useSiteData } from "@/context/SiteContext";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import TurnstileWidget from "@/components/common/TurnstileWidget";
import { stripePromise } from "@/lib/stripeClient";
import StripePaymentForm from "@/components/checkout/StripePaymentForm";
import { usePopup } from "@/context/PopupContext";
import { getProductUrl } from "@/lib/routes";
import { trackBeginCheckout, trackAddShippingInfo, trackAddPaymentInfo } from "@/lib/analytics";
import { rememberShippingChoice, rememberedShippingChoice } from "@/app/cart/CartShipping";
import { getAnalyticsIds, recordCheckoutChoice } from "@/lib/siteAnalytics";
import { rememberShopper } from "@/lib/pinterestTag";
import { isRestrictedCountry, RESTRICTED_COUNTRY_MESSAGE } from "@/lib/restrictedCountries";
import ThemedSelect from "@/components/ui/ThemedSelect";
import SitewideSaleNotice from "@/components/common/SitewideSaleNotice";
import { useCartPricingDisplay, CartLinePrice } from "@/components/common/CartPricing";
import { OPT_IN_TEXT } from "@/lib/marketing/consent-text";

const STRIPE_APPEARANCE = {
  theme: "flat",
  variables: {
    colorPrimary: "#16120f",
    colorBackground: "#faf7f2",
    colorText: "#16120f",
    colorTextSecondary: "#73675c",
    colorDanger: "#9b2c2c",
    fontFamily: "inherit",
    borderRadius: "0px",
    fontSizeBase: "15px",
    spacingUnit: "4px"
  },
  rules: {
    ".Input": {
      border: "1px solid #e2d9cc",
      padding: "13px 16px",
      boxShadow: "none"
    },
    ".Input:focus": {
      border: "1px solid #16120f",
      boxShadow: "none"
    },
    ".Label": {
      fontSize: "12px",
      fontWeight: "400",
      color: "#73675c"
    },
    ".Tab": {
      border: "1px solid #e2d9cc",
      borderRadius: "0px"
    },
    ".Tab--selected": {
      border: "1px solid #16120f",
      boxShadow: "none"
    }
  }
};

// Synthetic shipping selection used only when the order total is fully discounted to $0 —
// module-level so it's a stable reference across renders (avoids re-triggering the
// selection effect on every render the way an inline object literal would).
const FREE_ORDER_SHIPPING = {
  methodId: "free-order",
  methodName: "Free Shipping",
  cost: 0,
  provider: "free",
  zoneId: null,
  zoneName: null,
  currency: "USD",
  settings: null,
  conditions: null,
};

// Synthetic shipping selection used when shipping module is disabled in admin
const FREE_DELIVERY_METHOD = {
  methodId: "free-delivery",
  methodName: "Free Delivery",
  cost: 0,
  provider: "FREE_SHIPPING",
  zoneId: null,
  zoneName: null,
  currency: "USD",
  settings: null,
  conditions: null,
};

function getReferralCode() {
  try {
    const cookieMatch = document.cookie.match(/(^|;)\s*pairo_ref\s*=\s*([^;]+)/);
    if (cookieMatch) {
      const parsed = JSON.parse(decodeURIComponent(cookieMatch[2]));
      if (parsed && parsed.expiresAt > Date.now()) return parsed.code;
    }
    const stored = localStorage.getItem("pairo_ref");
    if (stored) {
      const parsed = JSON.parse(stored);
      if (parsed && parsed.expiresAt > Date.now()) return parsed.code;
    }
  } catch (e) { }
  return null;
}

// Spoken / short names people type for a country that differ from the canonical list name.
const COUNTRY_ALIASES = {
  usa: "United States",
  us: "United States",
  america: "United States",
  "united states of america": "United States",
  uk: "United Kingdom",
  britain: "United Kingdom",
  "great britain": "United Kingdom",
  england: "United Kingdom",
  uae: "United Arab Emirates",
};
const NO_ALIASES = {};

const optionName = (opt) => (typeof opt === "string" ? opt : opt?.name || "");
const optionIso = (opt) => (typeof opt === "string" ? "" : String(opt?.isoCode || ""));

// Countries that do not use postal codes (ISO 3166-1 alpha-2): the postal / ZIP field is optional for these.
const NO_POSTAL_COUNTRIES = new Set([
  "AE", "QA", "HK", "AO", "AG", "AW", "BS", "BZ", "BJ", "BO", "BW", "BF", "BI", "CM", "CF", "CG", "CD", "CK", "DJ", "DM",
  "FJ", "GM", "GH", "GD", "GY", "KI", "KM", "LY", "MO", "ML", "MR", "NR", "NU", "KP", "RW", "KN", "ST", "SC", "SL", "SB",
  "SO", "SR", "SY", "TL", "TG", "TK", "TO", "TV", "UG", "VU", "YE", "ZW",
]);
const isZipRequiredFor = (countryCode) => !NO_POSTAL_COUNTRIES.has(String(countryCode || "").trim().toUpperCase());

// Non-sensitive checkout fields kept in sessionStorage so a refresh does not lose them. Never card data.
const CHECKOUT_DRAFT_KEY = "pairo-checkout-draft";
const DRAFT_FIELDS = ["email", "firstName", "lastName", "phone", "country", "countryCode", "state", "stateCode", "street", "city", "county", "zip", "customerNote"];

function readCheckoutDraft() {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.sessionStorage.getItem(CHECKOUT_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (e) {
    return null;
  }
}

function writeCheckoutDraft(draft) {
  try {
    if (typeof window === "undefined") return;
    window.sessionStorage.setItem(CHECKOUT_DRAFT_KEY, JSON.stringify(draft));
  } catch (e) { }
}

function clearCheckoutDraft() {
  try {
    if (typeof window === "undefined") return;
    window.sessionStorage.removeItem(CHECKOUT_DRAFT_KEY);
  } catch (e) { }
}

const newIdempotencyKey = () => `pai_${Math.random().toString(36).substring(2, 15)}_${Date.now()}`;

function SearchableDropdown({
  label,
  placeholder,
  value,
  onChange,
  options = [],
  loading = false,
  required = false,
  labelClass,
  name,
  aliases = NO_ALIASES
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  // Until the shopper types, the list shows every option (not only the one already chosen).
  const [dirty, setDirty] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const dropdownRef = useRef(null);
  const inputRef = useRef(null);
  const baseId = `co-dd-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const listId = `${baseId}-list`;
  const optionId = (i) => `${baseId}-opt-${i}`;

  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
        setDirty(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    Promise.resolve().then(() => {
      setSearchTerm(value || "");
    });
  }, [value]);

  // Exact (case-insensitive) match on name, then alias, then ISO code.
  const findExact = useCallback((raw) => {
    const term = String(raw || "").trim().toLowerCase();
    if (!term) return undefined;
    const byName = options.find((opt) => optionName(opt).toLowerCase() === term);
    if (byName) return byName;
    const aliasTarget = aliases[term];
    if (aliasTarget) {
      const byAlias = options.find((opt) => optionName(opt).toLowerCase() === aliasTarget.toLowerCase());
      if (byAlias) return byAlias;
    }
    return options.find((opt) => optionIso(opt).toLowerCase() === term);
  }, [options, aliases]);

  const filteredOptions = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!dirty || !term) return options;
    const aliasTargets = new Set(
      Object.entries(aliases).filter(([alias]) => alias.startsWith(term)).map(([, target]) => target.toLowerCase())
    );
    const ranked = [];
    options.forEach((opt) => {
      const n = optionName(opt).toLowerCase();
      const iso = optionIso(opt).toLowerCase();
      let rank = -1;
      if (n === term || iso === term || aliases[term]?.toLowerCase() === n) rank = 0;
      else if (n.startsWith(term) || aliasTargets.has(n)) rank = 1;
      else if (n.includes(term)) rank = 2;
      if (rank >= 0) ranked.push({ opt, rank });
    });
    return ranked.sort((a, b) => a.rank - b.rank).map((r) => r.opt);
  }, [options, searchTerm, dirty, aliases]);

  const selectedIndexIn = (list) => {
    const current = (value || "").toLowerCase();
    return current ? list.findIndex((opt) => optionName(opt).toLowerCase() === current) : -1;
  };

  // Keep the keyboard-highlighted option scrolled into view.
  useEffect(() => {
    if (!isOpen || activeIndex < 0) return;
    document.getElementById(`${baseId}-opt-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [isOpen, activeIndex, baseId]);

  // onChange(value, option, committed): `committed` is true when the shopper chose the option (click, Enter, Tab, or
  // leaving the field resolved their text), false for each keystroke while they are still typing.
  const selectOption = (opt) => {
    const canonical = optionName(opt);
    setSearchTerm(canonical);
    setDirty(false);
    setIsOpen(false);
    setActiveIndex(-1);
    onChange(canonical, opt, true);
  };

  // Focus left the control: close, and resolve text like "UK" / "pk" to the real option.
  const closeAndResolve = () => {
    setIsOpen(false);
    setDirty(false);
    setActiveIndex(-1);
    const typed = inputRef.current ? inputRef.current.value : searchTerm;
    const found = findExact(typed);
    if (found && optionName(found) !== (value || "")) {
      selectOption(found);
    } else {
      setSearchTerm(value || typed || "");
    }
  };

  const handleKeyDown = (e) => {
    const count = filteredOptions.length;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setActiveIndex(selectedIndexIn(filteredOptions));
        return;
      }
      if (count > 0) setActiveIndex((i) => (i + 1 >= count ? 0 : i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setActiveIndex(selectedIndexIn(filteredOptions));
        return;
      }
      if (count > 0) setActiveIndex((i) => (i <= 0 ? count - 1 : i - 1));
    } else if (e.key === "Enter") {
      if (isOpen) {
        e.preventDefault(); // never submit/advance the surrounding form while choosing an option
        const opt = activeIndex >= 0 ? filteredOptions[activeIndex] : findExact(searchTerm);
        if (opt) selectOption(opt);
        else setIsOpen(false);
      }
    } else if (e.key === "Escape") {
      if (isOpen) {
        e.preventDefault();
        e.stopPropagation();
        setIsOpen(false);
        setDirty(false);
        setActiveIndex(-1);
        setSearchTerm(value || "");
      }
    } else if (e.key === "Tab") {
      // Tab accepts the highlighted match the shopper was typing toward, then lets focus move on.
      if (isOpen && dirty && activeIndex >= 0 && filteredOptions[activeIndex]) {
        selectOption(filteredOptions[activeIndex]);
      } else {
        setIsOpen(false);
        setDirty(false);
      }
    }
  };

  const hasOptions = filteredOptions.length > 0;

  return (
    <div
      className="space-y-1 relative"
      ref={dropdownRef}
      onBlur={(e) => {
        if (!dropdownRef.current?.contains(e.relatedTarget)) closeAndResolve();
      }}
    >
      <label htmlFor={baseId} className={labelClass}>{label}</label>
      {loading ? (
        <div className="flex items-center gap-2 px-4 h-12 border border-line text-[13px] text-stone">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading options…
        </div>
      ) : (
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-stone pointer-events-none">
            <Search className="w-3.5 h-3.5" />
          </span>
          <input
            ref={inputRef}
            id={baseId}
            name={name}
            type="text"
            role="combobox"
            aria-expanded={isOpen}
            aria-controls={isOpen && hasOptions ? listId : undefined}
            aria-activedescendant={isOpen && activeIndex >= 0 && hasOptions ? optionId(activeIndex) : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            placeholder={placeholder}
            value={searchTerm}
            onChange={(e) => {
              const val = e.target.value;
              setSearchTerm(val);
              setDirty(true);
              setIsOpen(true);
              setActiveIndex(val.trim() ? 0 : -1);
              // Only an exact name match is committed while typing (as the canonical spelling). Aliases / ISO codes
              // such as "UK" or "PK" resolve on Enter / Tab / blur so typing "IN" can still become "India".
              const found = options.find((opt) => optionName(opt).toLowerCase() === val.trim().toLowerCase());
              if (found) onChange(optionName(found), found, false);
              else onChange(val, undefined, false);
            }}
            onFocus={(e) => {
              const el = e.target;
              setIsOpen(true);
              setDirty(false);
              setActiveIndex(selectedIndexIn(options));
              requestAnimationFrame(() => { try { el.select(); } catch (err) { } });
            }}
            onClick={() => { if (!isOpen) { setIsOpen(true); setDirty(false); setActiveIndex(selectedIndexIn(options)); } }}
            onKeyDown={handleKeyDown}
            className="w-full h-12 bg-transparent border border-line pl-10 pr-10 text-base sm:text-[15px] text-ink focus:border-ink outline-none placeholder:text-stone transition-colors"
            required={required}
          />
          <span className="absolute right-4 top-1/2 -translate-y-1/2 text-stone pointer-events-none">
            <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
          </span>

          {isOpen && (
            hasOptions ? (
              <div
                id={listId}
                role="listbox"
                onMouseDown={(e) => e.preventDefault()}
                aria-label={typeof label === "string" ? label.replace(/\s*\*$/, "") : undefined}
                className="absolute z-[1000] left-0 right-0 mt-1 max-h-64 overflow-y-auto bg-paper border border-ink shadow-[0_12px_32px_rgba(22,18,15,0.12)]"
              >
                {filteredOptions.map((opt, idx) => {
                  const optName = optionName(opt);
                  const isSelected = optName.toLowerCase() === (value || "").toLowerCase();
                  const isActive = idx === activeIndex;
                  return (
                    <div
                      key={`${optName}-${idx}`}
                      id={optionId(idx)}
                      role="option"
                      aria-selected={isSelected}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => selectOption(opt)}
                      className={`w-full text-left px-4 py-2.5 text-[14px] transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-ink text-paper'
                          : isActive
                            ? 'bg-bone text-ink'
                            : 'text-ink hover:bg-bone'
                      }`}
                    >
                      {optName}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="absolute z-[1000] left-0 right-0 mt-1 bg-paper border border-line px-4 py-3 text-[13px] text-stone text-center" role="status">
                No matching options
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}

// Money shown to the customer: whole dollars stay "$199", cents always show two digits ("$24.50", not "$24.5"), and the
// separators do not depend on the visitor's browser language.
const money = (n) => {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return v.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
};

// Checkout fields by name, for "Form not finished: Email, ZIP code" on Orders › Abandoned Carts.
const CHECKOUT_FIELD_LABELS = {
  firstName: "First name",
  lastName: "Last name",
  email: "Email",
  phone: "Phone",
  country: "Country",
  state: "State",
  street: "Street address",
  city: "City",
  county: "County",
  zip: "ZIP code",
};

export default function CheckoutPage() {
  const siteData = useSiteData();
  const {
    cartItems,
    cartSubtotal,
    shippingCost,
    cartTotal,
    clearCart,
    appliedPromo,
    discountTotal,
    applyPromoCode,
    removePromoCode,
    selectedShipping,
    setSelectedShipping,
    affiliateDiscount,
    affiliateDiscountAmount,
    removeFromCart,
    isCartLoaded,
    recovering,
    quickAdding,
    setCheckoutEmail,
    refreshPromotions
  } = useCart();
  const { lines: priceLines, rows: discountLines, tone: saleTone } = useCartPricingDisplay();
  const { data: session } = useSession();
  const [profile, setProfile] = useState(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [promoCode, setPromoCode] = useState("");
  const [applyingPromo, setApplyingPromo] = useState(false);
  const [promoError, setPromoError] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  // "Email me about new arrivals and offers": unticked until the shopper ticks it.
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const turnstileRef = useRef(null);
  const paymentMethods = siteData?.commerce?.paymentMethods || {};
  const cardMethodEnabled = paymentMethods.cardEnabled !== false;
  const codMethodEnabled = paymentMethods.codEnabled !== false;
  const [paymentMethod, setPaymentMethod] = useState("card");
  const [clientSecret, setClientSecret] = useState("");
  const [loadingClientSecret, setLoadingClientSecret] = useState(false);
  const [paymentIntentError, setPaymentIntentError] = useState("");
  // Bumped each time the server changed an already-mounted PaymentIntent (new amount), so StripePaymentForm can call
  // elements.fetchUpdates() instead of the card form being unmounted (which would wipe the typed card number).
  const [intentVersion, setIntentVersion] = useState(0);
  const [summaryOpen, setSummaryOpen] = useState(false);
  // Location restore helpers: skip the "country changed -> clear state/city" reset for a country that was restored from the
  // saved draft / a saved address, and remember the last real state so a city is only cleared when the state truly changed.
  const skipLocationResetRef = useRef(null);
  const lastStateCodeRef = useRef("");
  // Form draft persistence
  const submittedRef = useRef(false);
  const draftSuppressedRef = useRef(false);
  const router = useRouter();
  const { showPopup } = usePopup();

  // Form State
  const [formData, setFormData] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    // No country is pre-selected: the shopper must pick their real one, so the country we record is always their own choice.
    country: "",
    countryCode: "",
    state: "",
    stateCode: "",
    street: "",
    city: "",
    county: "",
    zip: "",
    customerNote: ""
  });

  // Location cascade state
  const [countries, setCountries] = useState([]);
  const [states, setStates] = useState([]);
  const [cities, setCities] = useState([]);
  const [loadingStates, setLoadingStates] = useState(false);
  const [loadingCities, setLoadingCities] = useState(false);

  // Shipping rates state
  const [shippingRates, setShippingRates] = useState([]);
  const [loadingRates, setLoadingRates] = useState(false);
  const [shippingRatesFetched, setShippingRatesFetched] = useState(false);

  // Shipping module enabled/disabled state (defaults from SiteConfig, synced with server)
  const [serverShippingEnabled, setServerShippingEnabled] = useState(
    siteData?.commerce?.shippingEnabled !== false
  );
  const shippingEnabled = serverShippingEnabled;

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/shipping/calculate", { cache: "no-store" });
        const data = await res.json();
        if (active && data.success && typeof data.shippingEnabled === "boolean") {
          setServerShippingEnabled(data.shippingEnabled);
        }
      } catch (e) {
        // Fallback to siteData
      }
    })();
    return () => { active = false; };
  }, []);

  // A 100%-off coupon (or affiliate discount) can bring the pre-shipping amount to $0 —
  // in that case shipping is free and there's nothing to pay by card, so the checkout UI
  // switches to a simplified "no payment required" flow instead of the normal Stripe/COD choice.
  const isFreeOrder = Math.max(0, (cartSubtotal || 0) - (discountTotal || 0) - (affiliateDiscountAmount || 0)) <= 0;

  // Countries the store doesn't take orders from (Settings > Shipping > Blocked countries). Until the list has loaded
  // nothing is treated as blocked here; the server checks the same list before charging a card and creating the order.
  const [blockedCountries, setBlockedCountries] = useState({ codes: [], message: RESTRICTED_COUNTRY_MESSAGE });
  useEffect(() => {
    let active = true;
    fetch("/api/shipping/blocked-countries", { cache: "no-store" })
      .then(r => r.json())
      .then(d => {
        if (active && d.success && Array.isArray(d.codes)) {
          setBlockedCountries({ codes: d.codes, message: d.message || RESTRICTED_COUNTRY_MESSAGE });
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  // We don't ship to / serve some countries at all — block the entire rest of checkout the
  // moment that's selected, both here (immediate feedback) and authoritatively on the server
  // (so it can't be bypassed by skipping the UI). Once the country list has loaded, only the country actually chosen
  // (its code) counts: half-typed text such as "Ir" on the way to "Ireland" is not Iran's code "IR".
  const isRestricted = isRestrictedCountry(
    (formData.countryCode || countries.length === 0) ? formData.country : "",
    formData.countryCode,
    blockedCountries.codes
  );

  // "Personal information" — everything needed to actually fulfill and contact the customer
  // about this order. No payment method should even be offered until this is filled in, so a
  // shopper can't pay before we have anywhere to ship to or any way to reach them.
  // The postal code is only required for countries that actually use one.
  const zipRequired = isZipRequiredFor(formData.countryCode);
  const requiredFieldsFilled = ["email", "firstName", "lastName", "street", "city", "phone", ...(zipRequired ? ["zip"] : []), "country"]
    .every(f => String(formData[f] || "").trim().length > 0);

  // Automatically assign FREE_DELIVERY_METHOD when shipping module is off.
  // Force the free-shipping selection while the order is $0, and release it back to a real
  // rate selection once it no longer is (e.g. the coupon is removed or shipping is re-enabled).
  useEffect(() => {
    Promise.resolve().then(() => {
      if (!shippingEnabled) {
        if (selectedShipping?.methodId !== FREE_DELIVERY_METHOD.methodId) {
          setSelectedShipping(FREE_DELIVERY_METHOD);
        }
      } else if (isFreeOrder) {
        if (selectedShipping?.methodId !== FREE_ORDER_SHIPPING.methodId) {
          setSelectedShipping(FREE_ORDER_SHIPPING);
        }
      } else if (
        selectedShipping?.methodId === FREE_ORDER_SHIPPING.methodId ||
        selectedShipping?.methodId === FREE_DELIVERY_METHOD.methodId
      ) {
        setSelectedShipping(null);
      }
    });
  }, [shippingEnabled, isFreeOrder]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Restore the non-sensitive form fields + idempotency key saved before a refresh, or start a fresh key.
    // A key whose payment was already submitted is never reused (it may belong to a placed/consumed order).
    Promise.resolve().then(() => {
      const draft = readCheckoutDraft();
      let key = "";
      if (draft) {
        const saved = draft.fields && typeof draft.fields === "object" ? draft.fields : {};
        const restored = {};
        DRAFT_FIELDS.forEach((f) => {
          if (typeof saved[f] === "string" && saved[f]) restored[f] = saved[f];
        });
        if (Object.keys(restored).length > 0) {
          if (restored.countryCode) skipLocationResetRef.current = restored.countryCode;
          if (restored.stateCode) lastStateCodeRef.current = restored.stateCode;
          setFormData(prev => ({ ...prev, ...restored, email: prev.email || restored.email || "" }));
        }
        if (typeof draft.key === "string" && draft.key && !draft.submitted) key = draft.key;
      }
      setIdempotencyKey(key || newIdempotencyKey());
    });
  }, []);

  // Save the draft on every change (cheap; sessionStorage only, so it dies with the tab).
  useEffect(() => {
    if (!idempotencyKey || draftSuppressedRef.current) return;
    const fields = {};
    DRAFT_FIELDS.forEach((f) => { fields[f] = String(formData[f] || ""); });
    writeCheckoutDraft({ v: 1, key: idempotencyKey, submitted: submittedRef.current, fields });
  }, [idempotencyKey, formData]);

  const markPaymentSubmitted = useCallback(() => {
    // This key is now (potentially) attached to a real payment: a refresh must start a new key, not reuse it.
    submittedRef.current = true;
    if (!draftSuppressedRef.current) {
      const draft = readCheckoutDraft();
      if (draft) writeCheckoutDraft({ ...draft, submitted: true });
    }
  }, []);

  const discardCheckoutDraft = useCallback(() => {
    draftSuppressedRef.current = true;
    clearCheckoutDraft();
  }, []);

  // GA4 Event: begin_checkout
  const hasFiredBeginCheckout = useRef(false);
  useEffect(() => {
    if (isCartLoaded && cartItems.length > 0 && !hasFiredBeginCheckout.current) {
      hasFiredBeginCheckout.current = true;
      trackBeginCheckout(cartItems, cartTotal || cartSubtotal || 0);
    }
  }, [isCartLoaded, cartItems, cartTotal, cartSubtotal]);

  // GA4 Event: add_shipping_info — fire once the shopper has entered a shipping address and a method is selected.
  // A method is pre-selected as soon as rates load, so firing on the method alone counted every checkout visitor
  // (before begin_checkout and before they typed anything) as having added shipping info.
  const hasFiredShipping = useRef(false);
  const hasShippingAddress = Boolean(formData.street?.trim() && formData.city?.trim());
  useEffect(() => {
    if (selectedShipping && hasShippingAddress && cartItems.length > 0 && hasFiredBeginCheckout.current && !hasFiredShipping.current) {
      hasFiredShipping.current = true;
      trackAddShippingInfo(cartItems, cartTotal || cartSubtotal || 0, selectedShipping.methodName);
    }
  }, [selectedShipping, hasShippingAddress, cartItems, cartTotal, cartSubtotal]);

  // GA4 Event: add_payment_info — fired from handlePayment on order submission (see below).
  const hasFiredPayment = useRef(false);

  // Keep the selected payment method valid if the admin disables one
  useEffect(() => {
    Promise.resolve().then(() => {
      if (paymentMethod === "card" && !cardMethodEnabled && codMethodEnabled) {
        setPaymentMethod("cod");
      } else if (paymentMethod === "cod" && !codMethodEnabled && cardMethodEnabled) {
        setPaymentMethod("card");
      }
    });
  }, [cardMethodEnabled, codMethodEnabled, paymentMethod]);

  // Load all countries on mount
  useEffect(() => {
    fetch("/api/locations")
      .then(r => r.json())
      .then(d => { if (d.success) setCountries(d.data); })
      .catch(console.error);
  }, []);

  // Load states when country changes
  useEffect(() => {
    Promise.resolve().then(() => {
      if (!formData.countryCode) { setStates([]); setCities([]); return; }
      setLoadingStates(true);
      setCities([]);
      // A country that was just restored (refresh / saved address) keeps its state and city; any other country
      // change starts the state and city over.
      if (skipLocationResetRef.current && skipLocationResetRef.current === formData.countryCode) {
        skipLocationResetRef.current = null;
      } else {
        lastStateCodeRef.current = "";
        setFormData(prev => ({ ...prev, state: "", stateCode: "", city: "" }));
      }
      fetch(`/api/locations?countryCode=${formData.countryCode}`)
        .then(r => r.json())
        .then(d => {
          if (!d.success) return;
          setStates(d.data);
          // A restored / saved-address state name has no code yet: resolve it so the city list can load.
          setFormData(prev => {
            if (!prev.state || prev.stateCode) return prev;
            const match = d.data.find(st => st.name.toLowerCase() === prev.state.trim().toLowerCase());
            if (!match) return prev;
            lastStateCodeRef.current = match.isoCode;
            return { ...prev, state: match.name, stateCode: match.isoCode };
          });
        })
        .catch(console.error)
        .finally(() => setLoadingStates(false));
    });
  }, [formData.countryCode]);

  // Load cities when state changes
  useEffect(() => {
    Promise.resolve().then(() => {
      if (!formData.countryCode || !formData.stateCode) { setCities([]); return; }
      setLoadingCities(true);
      fetch(`/api/locations?countryCode=${formData.countryCode}&stateCode=${formData.stateCode}`)
        .then(r => r.json())
        .then(d => { if (d.success) setCities(d.data); })
        .catch(console.error)
        .finally(() => setLoadingCities(false));
    });
  }, [formData.countryCode, formData.stateCode]);

  useEffect(() => {
    if (session) {
      Promise.resolve().then(() => {
        setLoadingProfile(true);
        fetch("/api/user/profile")
          .then(res => res.json())
          .then(data => {
            setProfile(data);
            if (data.email) {
              setFormData(prev => ({ ...prev, email: data.email }));
            }
          })
          .catch(err => console.error("Error fetching profile at checkout:", err))
          .finally(() => setLoadingProfile(false));
      });
    }
  }, [session]);

  useEffect(() => {
    if (isCartLoaded && cartItems.length === 0 && !isProcessing && !isSuccess && !recovering && !quickAdding) {
      router.push("/cart");
    }
  }, [isCartLoaded, cartItems, router, isProcessing, isSuccess, recovering, quickAdding]);

  const savedAddresses = useMemo(() => {
    if (!profile) return [];
    const list = [];
    
    // 1. Saved profile addresses
    if (profile.addresses && Array.isArray(profile.addresses)) {
      profile.addresses.forEach(addr => {
        list.push({
          type: "Saved Address",
          fullName: addr.fullName,
          street: addr.street,
          city: addr.city,
          state: addr.state || "",
          zip: addr.zipCode || addr.zip || "",
          country: addr.country || "",
          phone: addr.phone || ""
        });
      });
    }

    // 2. Past order addresses
    if (profile.orderHistory && Array.isArray(profile.orderHistory)) {
      profile.orderHistory.forEach(ord => {
        if (ord.shippingAddress && ord.shippingAddress.street) {
          const addr = ord.shippingAddress;
          const isDup = list.some(item => 
            item.street.toLowerCase().trim() === addr.street.toLowerCase().trim() && 
            item.city.toLowerCase().trim() === addr.city.toLowerCase().trim()
          );
          if (!isDup) {
            list.push({
              type: `Past Order #${ord.orderNumber}`,
              fullName: addr.fullName,
              street: addr.street,
              city: addr.city,
              state: addr.state || "",
              zip: addr.zip || addr.zipCode || "",
              country: addr.country || "",
              phone: addr.phone || ""
            });
          }
        }
      });
    }

    return list;
  }, [profile]);

  const handleApplyPromo = async () => {
    if (!promoCode) return;
    setApplyingPromo(true);
    setPromoError("");
    const res = await applyPromoCode(promoCode.trim(), formData.email);
    setApplyingPromo(false);
    if (res.success) {
      setPromoCode("");
    } else {
      setPromoError(res.error || "This code could not be applied. Please try again.");
    }
  };

  // Fetch shipping rates when address fields are filled
  const fetchRates = useCallback(async () => {
    if (!shippingEnabled || isFreeOrder || !formData.country) return;
    setLoadingRates(true);
    try {
      const res = await fetch('/api/shipping/calculate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          address: { country: formData.country, countryCode: formData.countryCode, state: formData.state, stateCode: formData.stateCode, city: formData.city, zip: formData.zip },
          // Post-discount subtotal, so rate eligibility (e.g. "free shipping over $100")
          // matches what the server evaluates in checkoutPricing.js, not the pre-discount cart value.
          subtotal: Math.max(0, cartSubtotal - (discountTotal || 0) - (affiliateDiscountAmount || 0)),
          items: cartItems
        })
      });
      const data = await res.json();
      if (data.success) {
        if (data.shippingEnabled === false) {
          setServerShippingEnabled(false);
          setSelectedShipping(FREE_DELIVERY_METHOD);
          return;
        }
        const rates = data.rates || [];
        setShippingRates(rates);
        setShippingRatesFetched(true);
        // Keep the selection in step with the rates just fetched. A rate's cost (e.g. "free over $100") and its availability
        // change with the subtotal and the country, and a stale selection made the page show one total while the server
        // charged another, or failed at payment with "shipping method no longer available".
        const same = selectedShipping ? rates.find((r) => r.methodId === selectedShipping.methodId) : null;
        if (same) {
          if (same.cost !== selectedShipping.cost) setSelectedShipping(same);
        } else if (rates.length > 0) {
          // The method picked in the bag (or earlier here) when this address offers it, else the first.
          const want = selectedShipping?.methodId ?? rememberedShippingChoice();
          setSelectedShipping(rates.find((r) => String(r.methodId) === String(want)) || rates[0]);
        } else if (selectedShipping?.methodId !== FREE_DELIVERY_METHOD.methodId) {
          // No shipping method set up for this address: the server charges nothing for shipping
          // (checkoutPricing.resolveAuthoritativeShippingCost), so the order goes out with free delivery.
          setSelectedShipping(FREE_DELIVERY_METHOD);
        }
      }
    } catch (e) { console.error('Failed to fetch shipping rates', e); }
    finally { setLoadingRates(false); }
  }, [shippingEnabled, isFreeOrder, formData.country, formData.countryCode, formData.state, formData.stateCode, formData.city, formData.zip, cartSubtotal, discountTotal, affiliateDiscountAmount, cartItems, selectedShipping, setSelectedShipping]);

  // Debounce: fetch rates when address changes (skipped once the order is free or shipping module is off).
  useEffect(() => {
    if (!shippingEnabled || isFreeOrder) return;
    const t = setTimeout(fetchRates, 600);
    return () => clearTimeout(t);
  }, [fetchRates, shippingEnabled, isFreeOrder]);

  // The cart's discounts are re-priced for the email typed here (once it looks complete), so a promotion this shopper
  // has already used up is left out, with a notice, before the order is placed rather than at submit.
  useEffect(() => {
    const email = (formData.email || "").trim().toLowerCase();
    const complete = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email) && email.length <= 100;
    const t = setTimeout(() => setCheckoutEmail(complete ? email : ""), 500);
    return () => clearTimeout(t);
  }, [formData.email, setCheckoutEmail]);

  // Checkout said the total changed (an offer was used up since the cart was priced): show why and the new total, and
  // re-price the cart so the summary shows it. The shopper confirms by placing the order again.
  const showPriceChanged = useCallback((data) => {
    refreshPromotions();
    const total = Number(data?.total);
    showPopup({
      title: "Your total has changed",
      message: `${data?.error || "One of your discounts is no longer available."}${Number.isFinite(total) ? ` New total: $${total.toFixed(2)}.` : ""}`,
      type: "error",
    });
  }, [refreshPromotions, showPopup]);

  // Debounced email-change promo code validation
  useEffect(() => {
    // Only a code the customer typed is re-checked against their email, and only once the email looks complete (not on
    // fragments like "john@gmail.c"). A coupon that no longer applies is really taken off, not just reported as removed.
    if (appliedPromo?.code && formData.email && /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+.[a-zA-Z]{2,}$/.test(formData.email.trim())) {
      const delayDebounceFn = setTimeout(() => {
        const revalidate = async () => {
          setPromoError("");
          const res = await applyPromoCode(appliedPromo.code, formData.email);
          if (!res.success) {
            removePromoCode();
            setPromoError(`Coupon removed: ${res.error || "it does not apply to this email"}`);
          }
        };
        revalidate();
      }, 500);
      return () => clearTimeout(delayDebounceFn);
    }
  }, [formData.email, appliedPromo?.code, applyPromoCode, removePromoCode]);

  const [errors, setErrors] = useState({});

  const validateField = (name, value) => {
    let error = "";
    const cleanVal = (value || "").trim();

    if (["email", "firstName", "lastName", "street", "city", "phone", "country"].includes(name) && !cleanVal) {
      return "This field is required";
    }

    switch (name) {
      case "firstName":
      case "lastName":
        if (cleanVal && cleanVal.length > 50) {
          error = "Must be at most 50 characters";
        } else if (cleanVal && !/^[\p{L}\p{M}\s'’.\-]+$/u.test(cleanVal)) {
          // Any language's letters, plus apostrophes, dots and hyphens (O'Brien, José, Müller, Jr.).
          error = "Only letters, spaces, apostrophes, dots or hyphens are allowed";
        }
        break;
      case "email":
        if (cleanVal && !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(cleanVal)) {
          error = "Please enter a valid email address";
        } else if (cleanVal && cleanVal.length > 100) {
          error = "Email is too long";
        }
        break;
      case "phone":
        if (cleanVal && (!/^\+?[0-9\s\-\(\)]{7,20}$/.test(cleanVal) || cleanVal.replace(/\D/g, "").length < 7)) {
          error = "Please enter a valid phone number (7-20 digits)";
        }
        break;
      case "street":
        if (cleanVal && cleanVal.length < 5) {
          error = "Please enter a valid street address";
        } else if (cleanVal && cleanVal.length > 150) {
          error = "Address is too long";
        }
        break;
      case "city":
        if (cleanVal && cleanVal.length < 2) {
          error = "Please enter a valid city";
        } else if (cleanVal && cleanVal.length > 50) {
          error = "City name is too long";
        } else if (cleanVal && !/^[\p{L}\p{M}\s'’.\-]+$/u.test(cleanVal)) {
          error = "City contains invalid characters";
        }
        break;
      case "zip": {
        const countryCode = (formData.countryCode || "").toUpperCase();
        if (!isZipRequiredFor(countryCode)) {
          // This country has no postal codes: an empty value is fine and anything entered is accepted as typed.
          break;
        }
        if (!cleanVal) {
          error = "Postal code / ZIP is required";
        } else if (countryCode === "US") {
          if (!/^\d{5}(-\d{4})?$/.test(cleanVal)) {
            error = "US ZIP code must be 5 digits (e.g., 90210) or 5+4 format";
          }
        } else if (countryCode === "PK") {
          if (!/^\d{5}$/.test(cleanVal)) {
            error = "Pakistan postal code must be exactly 5 digits (e.g., 44000)";
          }
        } else if (countryCode === "GB") {
          if (!/^[A-Z]{1,2}[0-9R][0-9A-Z]?\s*[0-9][ABD-HJLNP-UW-Z]{2}$/i.test(cleanVal)) {
            error = "Please enter a valid UK postcode (e.g., SW1A 1AA)";
          }
        } else if (countryCode === "CA") {
          if (!/^[A-Z][0-9][A-Z]\s*[0-9][A-Z][0-9]$/i.test(cleanVal)) {
            error = "Please enter a valid Canadian postal code (e.g., K1A 0B1)";
          }
        } else {
          // General fallback: must contain at least one digit and be 3-10 alphanumeric characters
          if (!/^(?=.*\d)[A-Za-z0-9\s\-]{3,10}$/.test(cleanVal)) {
            error = "Please enter a valid postal code (3-10 characters, including digits)";
          }
        }
        break;
      }
      default:
        break;
    }
    return error;
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    
    // Sanitize input values on the fly: restrict emojis, script tags, HTML tags
    let sanitized = value
      .replace(/[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011\u2600-\u26FF]|\uD83E[\uDD10-\uDDFF]/g, "")
      .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      // Only real tags (a "<" followed by a letter, or "</" + letter). "deliver before <10am" keeps its text.
      .replace(/<\/?[a-z][^>]*>/gi, "");

    if (name === "firstName" || name === "lastName" || name === "city") {
      sanitized = sanitized.slice(0, 50);
    } else if (name === "email") {
      sanitized = sanitized.slice(0, 100);
    } else if (name === "phone") {
      sanitized = sanitized.replace(/[^0-9\s\+\-\(\)]/g, "").slice(0, 25);
    } else if (name === "street") {
      sanitized = sanitized.slice(0, 150);
    } else if (name === "zip") {
      sanitized = sanitized.slice(0, 10);
    }

    setFormData(prev => ({ ...prev, [name]: sanitized }));

    const error = validateField(name, sanitized);
    setErrors(prev => ({ ...prev, [name]: error }));
  };

  // The payment method's name as staff know it (Orders › Abandoned Carts).
  const paymentMethodLabel = () => (isFreeOrder ? "Free order" : paymentMethod === "cod" ? "Cash on Delivery" : "Card");
  // A payment method the shopper picks (not the default the page sets): noted in their journey.
  const pickPayment = (key) => {
    setPaymentMethod(key);
    recordCheckoutChoice("Payment method", key === "cod" ? "Cash on Delivery" : "Card");
  };
  // Why an attempt failed in the browser (form, security check, connection): on the shopper's
  // abandoned cart, "Why not completed". Server-side failures are recorded by the server.
  const reportCheckoutError = (entry) => {
    if (!idempotencyKey) return;
    fetch("/api/checkout/abandoned-cart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({ sessionKey: idempotencyKey, checkoutError: { method: paymentMethodLabel(), ...entry } }),
    }).catch(() => {});
  };

  const validateForm = () => {
    const newErrors = {};
    Object.keys(formData).forEach(key => {
      if (key !== "customerNote" && key !== "stateCode" && key !== "countryCode") {
        const err = validateField(key, formData[key]);
        if (err) {
          newErrors[key] = err;
        }
      }
    });

    // The country must be one of the real countries: free text such as "Pakist" has no country code, which silently
    // skipped the ZIP rules, the restricted-country check and the shipping-zone match. (Only enforced while the list is loaded.)
    if (countries.length > 0 && formData.country && !formData.countryCode) {
      const found = countries.find((c) => c.name.toLowerCase() === formData.country.trim().toLowerCase());
      if (found) {
        setFormData((prev) => ({ ...prev, country: found.name, countryCode: found.isoCode }));
      } else {
        newErrors.country = "Please choose your country from the list";
      }
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      const keys = Object.keys(newErrors);
      const fields = keys.map((k) => CHECKOUT_FIELD_LABELS[k] || k).join(", ");
      const empty = keys.filter((k) => !String(formData[k] || "").trim()).length;
      const lead = empty === keys.length ? "Missing" : empty === 0 ? "Not valid" : "Missing or not valid";
      reportCheckoutError({ reason: "form", message: "Please check the highlighted fields.", summary: `${lead}: ${fields}`, detail: fields });
      const firstErrKey = Object.keys(newErrors)[0];
      const el = document.getElementsByName(firstErrKey)[0] || (firstErrKey === "country" ? document.querySelector('input[placeholder^="Search Country"]') : null);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.focus();
      }
      return false;
    }

    if (!turnstileToken) {
      reportCheckoutError({ reason: "security", message: "Please complete the security check before placing your order.", detail: "Pressed Pay before the security check finished" });
      showPopup({
        title: "Security Check Required",
        message: "Please complete the security check before placing your order.",
        type: "warning",
      });
      return;
    }
    return true;
  };

  const buildCheckoutPayload = () => ({
    items: cartItems,
    idempotencyKey,
          turnstileToken,
    expectedFree: isFreeOrder,
    customerEmail: formData.email,
    customerNote: formData.customerNote,
    marketingOptIn,
    shippingAddress: {
      fullName: `${formData.firstName} ${formData.lastName}`,
      street: formData.street,
      city: formData.city,
      county: formData.county || "",
      state: formData.state,
      zip: formData.zip,
      phone: formData.phone,
      country: formData.country,
      countryCode: formData.countryCode,
      // Not stored on the order; lets the server match a zone written with state codes ("CA").
      stateCode: formData.stateCode || ""
    },
    shippingSnapshot: (!shippingEnabled)
      ? {
          version: 1,
          zoneId: null,
          zoneName: 'Free Delivery',
          methodId: 'free-delivery',
          methodName: 'Free Delivery',
          provider: 'FREE_SHIPPING',
          cost: 0,
          currency: 'USD',
          settings: null,
          conditions: null,
          capturedAt: new Date().toISOString()
        }
      : selectedShipping ? {
          version: 1,
          zoneId: selectedShipping.zoneId,
          zoneName: selectedShipping.zoneName,
          methodId: selectedShipping.methodId,
          methodName: selectedShipping.methodName,
          provider: selectedShipping.provider,
          cost: selectedShipping.cost,
          currency: selectedShipping.currency,
          settings: selectedShipping.settings,
          conditions: selectedShipping.conditions,
          capturedAt: new Date().toISOString()
        } : null,
    referralCode: getReferralCode(),
    financials: {
      subtotal: cartSubtotal,
      shippingCost: shippingCost,
      discountTotal: discountTotal || 0,
      total: cartTotal,
      promoCode: appliedPromo?.code || null
    }
  });

  const buildCheckoutPayloadRef = useRef(buildCheckoutPayload);
  useEffect(() => {
    buildCheckoutPayloadRef.current = buildCheckoutPayload;
  });

  // Is every required field present AND valid? (Stricter than requiredFieldsFilled, which only checks non-empty and decides
  // whether the payment section is revealed.) The first PaymentIntent is only created once this holds, so a half-typed
  // email / phone / zip never snapshots a bogus order.
  const formValid = ["email", "firstName", "lastName", "street", "city", "phone", "zip", "country"]
    .every((f) => validateField(f, formData[f]) === "") && (countries.length === 0 || !!formData.countryCode);

  const clientSecretRef = useRef("");
  useEffect(() => { clientSecretRef.current = clientSecret; }, [clientSecret]);
  const intentSeqRef = useRef(0);

  // Create the PaymentIntent, or - for the same idempotency key - update its amount. The server returns the SAME
  // client secret on an update, so a mounted card form is never replaced because the total changed.
  const fetchClientSecret = useCallback(async (payload) => {
    const seq = ++intentSeqRef.current;
    setLoadingClientSecret(true);
    setPaymentIntentError("");
    try {
      const res = await fetch("/api/checkout/create-payment-intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (seq !== intentSeqRef.current) return; // a newer request superseded this one
      if (data.success) {
        const hadSecret = !!clientSecretRef.current;
        setClientSecret((prev) => (prev === data.clientSecret ? prev : data.clientSecret));
        // Same secret already on screen: the amount may have changed, so ask the mounted element to re-read it.
        if (hadSecret && clientSecretRef.current === data.clientSecret) setIntentVersion((v) => v + 1);
      } else if (res.status === 409 && !data.priceChanged && !clientSecretRef.current) {
        // This key already belongs to a placed order (e.g. a restored draft): start over with a fresh key.
        setIdempotencyKey(newIdempotencyKey());
      } else {
        // Keep any already-mounted card form (and what the shopper typed into it); just surface the problem.
        setPaymentIntentError(data.error || "Unable to initialize payment. Please try again.");
      }
    } catch (err) {
      if (seq !== intentSeqRef.current) return;
      setPaymentIntentError("Unable to initialize payment. Please try again.");
    } finally {
      if (seq === intentSeqRef.current) setLoadingClientSecret(false);
    }
  }, []);

  // Debounce: create the PaymentIntent (first time) or update its amount (later changes) when priced inputs change. Never
  // called for a free ($0) order - Stripe can't create a $0 PaymentIntent, and there's nothing to pay. The existing
  // clientSecret is deliberately NOT cleared here: that would unmount <Elements> and wipe the typed card details.
  useEffect(() => {
    if (paymentMethod !== "card" || isFreeOrder) return;
    if (!idempotencyKey || !cartItems || cartItems.length === 0) return;
    // Not until there's somewhere to ship to and someone to contact (valid, not just non-empty) - also avoids ever
    // snapshotting a blank checkout payload in the first place.
    if (isRestricted || !formValid) return;

    const t = setTimeout(() => {
      fetchClientSecret(buildCheckoutPayloadRef.current());
    }, 600);
    return () => clearTimeout(t);
  }, [paymentMethod, isFreeOrder, idempotencyKey, cartItems, cartSubtotal, shippingCost, appliedPromo?.code, discountTotal, selectedShipping, fetchClientSecret, isRestricted, formValid]);

  const retryPaymentIntent = () => {
    if (!formValid) {
      validateForm();
      return;
    }
    fetchClientSecret(buildCheckoutPayloadRef.current());
  };

  // Autosave an abandoned-cart snapshot once the shopper has actually started entering their
  // details (not just landed on the page with items in cart) — so if they leave without
  // finishing, the admin can still see who they were, what they wanted, and when. Debounced to
  // avoid hammering the server on every keystroke; marked "recovered" server-side the moment
  // this same idempotencyKey turns into a real order.
  const hasStartedCheckout = Boolean((formData.email || formData.lastName || formData.street || "").trim());
  useEffect(() => {
    if (!idempotencyKey || !hasStartedCheckout || !cartItems || cartItems.length === 0) return;

    const t = setTimeout(() => {
      rememberShopper({
        email: formData.email, phone: formData.phone, firstName: formData.firstName, lastName: formData.lastName,
        city: formData.city, state: formData.state, zip: formData.zip, country: formData.countryCode || formData.country,
      });
      fetch("/api/checkout/abandoned-cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionKey: idempotencyKey,
          // Links this cart to the shopper's visits (Orders › Abandoned Carts › View journey).
          analytics: getAnalyticsIds(),
          items: cartItems,
          cartSubtotal,
          cartTotal,
          contact: { email: formData.email, firstName: formData.firstName, lastName: formData.lastName, phone: formData.phone },
          shippingAddress: {
            fullName: `${formData.firstName} ${formData.lastName}`.trim(),
            street: formData.street,
            city: formData.city,
            county: formData.county || "",
            state: formData.state,
            zip: formData.zip,
            country: formData.country,
            phone: formData.phone,
          },
        }),
      }).catch(() => {});
    }, 2000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idempotencyKey, hasStartedCheckout, cartItems, cartSubtotal, cartTotal, formData.email, formData.firstName, formData.lastName, formData.phone, formData.street, formData.city, formData.state, formData.zip, formData.country]);

  // The PaymentIntent above is created/refreshed only when cart contents, shipping cost,
  // promo code, or the selected shipping method change — NOT when the shopper edits their
  // email, name, street, or phone. Those fields can be auto-selected (e.g. the default
  // "United States" country already lets a shipping rate resolve before the shopper has
  // typed anything else) long before the contact/address fields are filled in, so the very
  // first PaymentIntent snapshot can capture a nearly-blank form. The server only ever builds
  // the final order from whatever was last stored against this PaymentIntent — never anything
  // sent at the moment of clicking "pay" — so without this, a shopper who fills the form in a
  // particular order (or whose browser autofills address but not name/email) can pay
  // successfully while the saved order ends up with a blank/incomplete shipping address, with
  // no error shown anywhere. Re-sending the payload right before confirming payment guarantees
  // the stored checkout data matches what just passed validation, not a stale early snapshot.
  const finalizeAndValidateForPayment = async () => {
    if (!validateForm()) return false;
    try {
      const res = await fetch("/api/checkout/create-payment-intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // priceCheck: stop (nothing charged) if a discount on screen can't be used any more.
        body: JSON.stringify({ ...buildCheckoutPayloadRef.current(), priceCheck: true })
      });
      const data = await res.json();
      if (data.priceChanged) {
        showPriceChanged(data);
        return false;
      }
      if (!data.success) {
        showPopup({
          title: "Order Details Changed",
          message: data.error || "Please double-check your information and try again.",
          type: "error",
        });
        return false;
      }
      return true;
    } catch (err) {
      showPopup({
        title: "Network Error",
        message: "Could not confirm your order details. Please check your connection and try again.",
        type: "error",
      });
      return false;
    }
  };

  const handlePayment = async () => {
    if (!validateForm()) return;

    // GA4 Event: add_payment_info — the shopper submitted the order with payment details.
    if (!hasFiredPayment.current) {
      hasFiredPayment.current = true;
      trackAddPaymentInfo(cartItems, cartTotal || cartSubtotal || 0, isFreeOrder ? "Free" : (paymentMethod === "cod" ? "Cash on Delivery" : "Card"));
    }

    setIsProcessing(true);
    let orderPlaced = false;

    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildCheckoutPayloadRef.current())
      });

      const data = await response.json();

      if (data.priceChanged) {
        // Nothing was placed or charged: the shopper reviews the new total and places the order again to confirm.
        turnstileRef.current?.reset();
        setTurnstileToken("");
        showPriceChanged(data);
      } else if (data.success) {
        orderPlaced = true; // keep the button disabled while the thank-you page loads, so a second tap cannot send a second request
        discardCheckoutDraft();
        setIsSuccess(true);
        clearCart();
        router.push(`/checkout/success?${data.orderId ? `id=${data.orderId}&k=${data.trackingKey || ""}&` : ""}orderNumber=${data.orderNumber}`);
      } else {
        turnstileRef.current?.reset();
        setTurnstileToken("");
        showPopup({
          title: "Order Failed",
          message: data.error || "Unable to complete order. Please check your information and try again.",
          type: "error",
        });
      }
    } catch (err) {
      turnstileRef.current?.reset();
      setTurnstileToken("");
      console.error(err);
      reportCheckoutError({ reason: "connection", message: "An unexpected error occurred during checkout. Please try again.", detail: `The order request did not complete in the browser (${String(err?.message || err).slice(0, 120)})` });
      showPopup({
        title: "Order Error",
        message: "An unexpected error occurred during checkout. Please try again.",
        type: "error",
      });
    } finally {
      if (!orderPlaced) setIsProcessing(false);
    }
  };

  const elementsOptions = useMemo(() => ({ clientSecret, appearance: STRIPE_APPEARANCE }), [clientSecret]);

  // The CAPTCHA sits directly above whichever button places the order (card pay button or COD / free "Complete Order"),
  // so the shopper sees it before paying. Only one of the two is ever rendered at a time.
  const securityCheck = (!isRestricted && requiredFieldsFilled) ? (
    <TurnstileWidget
      ref={turnstileRef}
      onVerify={(token) => setTurnstileToken(token)}
      onExpire={() => setTurnstileToken("")}
      onError={() => setTurnstileToken("")}
    />
  ) : null;

  // Items + discount code + totals: one block, rendered in the desktop sidebar and in the collapsible mobile summary,
  // so the coupon / cart state is shared (never duplicated).
  // Sale amounts in the revamp's one accent (brass), never the sale red.
  const brassTone = { ...saleTone, text: "var(--color-brass)" };
  const orderSummaryBody = (
    <>
    {/* Cart Products List */}
    <div className="divide-y divide-sand max-h-[420px] overflow-y-auto pr-2 custom-scrollbar">
      {(cartItems || []).map((item, index) => {
        const itemImage = item.image || (Array.isArray(item.images) && item.images[0]) || "/placeholder.jpg";
        const itemKey = `${item.id || item._id}-${item.selectedSize || "Standard"}-${item.selectedColor || "Standard"}-${index}`;
        const uniqueKeyForCart = getCartItemKey(item);
        return (
          <div key={itemKey} className="flex gap-4 items-start py-4 first:pt-0 last:pb-0">
            <div className="relative shrink-0 w-16 aspect-[4/5]">
              <Link 
                href={getProductUrl(item)} 
                className="block w-full h-full bg-paper overflow-hidden hover:opacity-85 transition-opacity"
                title={item.name}
              >
                <img src={itemImage} alt={item.name} className="w-full h-full object-cover" />
              </Link>
              <span className="absolute -top-2 -right-2 bg-ink text-paper rounded-full w-5 h-5 flex items-center justify-center text-[10px] font-medium z-10 pointer-events-none">
                {item.quantity}
              </span>
            </div>
            <div className="flex-1 space-y-0.5 min-w-0">
              <Link 
                href={getProductUrl(item)} 
                className="text-[14px] leading-snug text-ink break-words hover:underline underline-offset-4 decoration-sand block"
                title={item.name}
              >
                {item.name}
              </Link>

              {item.selectedOptions && (
                <p className="text-[12px] text-stone">
                  {Object.entries(item.selectedOptions).map(([k, v]) => `${k}: ${v}`).join(" / ")}
                </p>
              )}

              {/* Made to Measure Badge */}
              {item.madeToMeasure?.enabled && (
                <div className="mt-1">
                  <span className="inline-flex items-center h-6 px-2.5 border border-sand text-ink text-[10px] font-medium uppercase tracking-[0.14em]">
                    Made to measure
                  </span>
                  <details className="mt-1">
                    <summary className="text-[12px] text-stone cursor-pointer hover:text-ink transition-colors select-none underline underline-offset-4 decoration-sand">View measurements</summary>
                    <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[12px] text-ink-soft">
                      {Object.entries(item.madeToMeasure.measurements || {}).map(([k, v]) => v ? (
                        <span key={k}><span className="capitalize text-stone">{k.replace(/([A-Z])/g, ' $1')}</span>: {v} {item.madeToMeasure.unit}</span>
                      ) : null)}
                      {item.madeToMeasure.notes && <span className="col-span-2 italic text-stone">Note: {item.madeToMeasure.notes}</span>}
                    </div>
                  </details>
                </div>
              )}

              {/* Corporate Gifting Badge */}
              {item.corporateGifting?.enabled && (
                <div className="mt-1">
                  <span className="inline-flex items-center h-6 px-2.5 border border-sand text-ink text-[10px] font-medium uppercase tracking-[0.14em]">
                    Corporate gifting · {(item.corporateGifting.selections || []).length} items
                  </span>
                  <details className="mt-1">
                    <summary className="text-[12px] text-stone cursor-pointer hover:text-ink transition-colors select-none underline underline-offset-4 decoration-sand">View selected items</summary>
                    <div className="mt-1.5 space-y-0.5 text-[12px] text-ink-soft">
                      {(item.corporateGifting.selections || []).map((sel, selIdx) => (
                        <div key={sel.itemId || selIdx}>
                          {sel.name}{sel.priceDelta > 0 ? ` (+$${Number(sel.priceDelta).toFixed(2)})` : ""}{sel.artwork?.name ? ` — logo: ${sel.artwork.name}` : " — no logo uploaded"}
                        </div>
                      ))}
                    </div>
                  </details>
                </div>
              )}

              <div className="flex items-center justify-between pt-1">
                <CartLinePrice item={item} line={priceLines[index]} tone={brassTone} align="left" amountClassName="text-[14px] text-ink tabular-nums" />
                <button
                  type="button"
                  onClick={() => removeFromCart(uniqueKeyForCart)}
                  className="inline-flex items-center justify-center min-h-[32px] min-w-[32px] px-2 -mr-2 text-[12px] text-stone hover:text-ink underline underline-offset-4 decoration-sand transition-colors cursor-pointer"
                >
                  Remove
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>

    {/* Coupon Code Input */}
    <div className="pt-6 border-t border-sand space-y-2">
      <SitewideSaleNotice className="mb-3" />
      <div className="flex">
        <input
          type="text"
          aria-label="Discount code"
          placeholder="Discount code"
          value={promoCode}
          onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
          className="pl-input flex-1 min-w-0 bg-paper border-r-0 text-[13px] uppercase tracking-wider"
        />
        <button
          type="button"
          onClick={handleApplyPromo}
          disabled={!promoCode || applyingPromo}
          className="pl-btn pl-btn-secondary shrink-0 px-5 disabled:opacity-50"
        >
          {applyingPromo ? "…" : "Apply"}
        </button>
      </div>
      {promoError && <p role="alert" className="text-[12px] text-[#9b2c2c]">{promoError}</p>}
      {appliedPromo && (discountTotal > 0 || appliedPromo.isAutomatic === false) && (
        <div className="flex items-center justify-between gap-3 text-[12px]">
          <span className="text-ink">
            {appliedPromo.appliedPromotions?.find((p) => p.isSitewide)
              ? `${appliedPromo.appliedPromotions.find((p) => p.isSitewide).title} applied automatically`
              : <>Discount ({appliedPromo.code || appliedPromo.appliedPromotions?.[0]?.title || "Promotion"}) applied</>}
          </span>
          {/* The site-wide sale has nothing to remove: removing it would only re-apply it. */}
          {!appliedPromo.appliedPromotions?.some((p) => p.isSitewide) && (
          <button
            type="button"
            onClick={removePromoCode}
            className="inline-flex items-center justify-center min-h-[32px] px-2 -mr-2 text-stone hover:text-ink underline underline-offset-4 decoration-sand cursor-pointer"
          >
            Remove
          </button>
          )}
        </div>
      )}
    </div>

    {/* Pricing Summary */}
    <div className="space-y-3.5 pt-6 border-t border-sand text-[14px] text-ink">
      <div className="flex justify-between items-center">
        <span className="text-stone">Subtotal</span>
        <span className="tabular-nums">${money(cartSubtotal)}</span>
      </div>

      {discountLines.map((row) => (
        <div key={row.key} className="flex justify-between items-center gap-3 text-brass" style={row.isSitewide ? { color: brassTone.text } : undefined}>
          <span>{row.label}</span>
          <span className="tabular-nums whitespace-nowrap">{"\u2212"}${money(row.amount)}</span>
        </div>
      ))}

      {affiliateDiscount?.type !== "None" && affiliateDiscountAmount > 0 && (
        <div className="flex justify-between items-center text-brass">
          <span>Referral discount</span>
          <span className="tabular-nums">-${money(affiliateDiscountAmount)}</span>
        </div>
      )}

      <div className="flex justify-between items-center">
        <span className="text-stone">Shipping</span>
        <span className="tabular-nums text-right">
          {selectedShipping
            ? (shippingCost === 0 ? "Free" : `${money(shippingCost)}`)
            : (!shippingEnabled ? "Free" : "Calculated at next step")}
        </span>
      </div>

      <div className="pt-6 mt-2 flex justify-between items-baseline border-t border-sand">
        <span className="text-[12px] uppercase tracking-[0.14em] text-ink">Total</span>
        <span className="font-[family-name:var(--font-display)] text-[34px] leading-none text-ink tabular-nums">${money(cartTotal)}</span>
      </div>
    </div>
    </>
  );

  const brandName = siteData?.siteSettings?.general?.brandName || "";
  // Revamp: square 48 px fields with a hairline border (the pl-input look), quiet labels above.
  const inputClass = "w-full h-12 bg-transparent border border-line px-4 text-base sm:text-[15px] text-ink placeholder:text-stone focus:border-ink outline-none transition-colors duration-200";
  const labelClass = "block text-[12px] text-stone mb-1.5";

  if (!isCartLoaded || recovering || quickAdding) {
    return (
      <div className="bg-paper min-h-screen text-ink selection:bg-ink selection:text-paper">
        <main className="pl-container pt-10 pb-20 md:pt-14 md:pb-28" aria-busy="true">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            {/* Left Form Column Skeleton */}
            <div className="lg:col-span-7 space-y-8">
              {/* Contact Info */}
              <section className="space-y-4">
                <div className="flex justify-between items-baseline">
                  <div className="w-16 h-4 bg-bone animate-pulse" />
                  <div className="w-12 h-3 bg-bone animate-pulse" />
                </div>
                <div className="w-full h-12 bg-bone animate-pulse" />
              </section>

              {/* Delivery Info */}
              <section className="space-y-4">
                <div className="w-16 h-4 bg-bone animate-pulse" />
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="w-full h-12 bg-bone animate-pulse" />
                    <div className="w-full h-12 bg-bone animate-pulse" />
                  </div>
                  <div className="w-full h-12 bg-bone animate-pulse" />
                  <div className="grid grid-cols-3 gap-4">
                    <div className="w-full h-12 bg-bone animate-pulse" />
                    <div className="w-full h-12 bg-bone animate-pulse" />
                    <div className="w-full h-12 bg-bone animate-pulse" />
                  </div>
                  <div className="w-full h-12 bg-bone animate-pulse" />
                </div>
              </section>
            </div>

            {/* Right Summary Column Skeleton */}
            <div className="lg:col-span-5 bg-bone p-6 md:p-8 space-y-6">
              <div className="w-24 h-4 bg-sand/60 animate-pulse" />
              <div className="space-y-4 pt-2">
                {[1, 2].map((i) => (
                  <div key={i} className="flex gap-4 items-center">
                    <div className="w-10 h-12 bg-sand/60 animate-pulse" />
                    <div className="flex-1 space-y-1.5">
                      <div className="w-1/2 h-3 bg-sand/60 animate-pulse" />
                      <div className="w-1/4 h-2 bg-sand/60 animate-pulse" />
                    </div>
                    <div className="w-12 h-3 bg-sand/60 animate-pulse" />
                  </div>
                ))}
                <div className="pt-4 border-t border-sand flex justify-between">
                  <div className="w-16 h-3 bg-sand/60 animate-pulse" />
                  <div className="w-12 h-3 bg-sand/60 animate-pulse" />
                </div>
                <div className="flex justify-between">
                  <div className="w-24 h-4 bg-sand/60 animate-pulse" />
                  <div className="w-16 h-6 bg-sand/60 animate-pulse" />
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="bg-paper min-h-screen text-ink selection:bg-ink selection:text-paper">
      {/* Loading Overlay */}
      {isProcessing && (
        <div className="fixed inset-0 bg-paper/85 backdrop-blur-sm z-50 flex flex-col items-center justify-center space-y-5" role="status">
          <Loader2 className="w-8 h-8 animate-spin text-ink" strokeWidth={1.5} />
          <p className="pl-display-s text-ink">Placing your order…</p>
        </div>
      )}



      {/* Main Container - Matches site margins/padding */}
      <div className="pl-container pt-10 pb-20 md:pt-14 md:pb-28">
        <div className="flex items-end justify-between gap-4 border-b border-line pb-8 mb-10">
          <div>
            <p className="pl-eyebrow mb-3 inline-flex items-center gap-2"><Lock className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />Secure checkout</p>
            <h1 className="pl-display-l text-ink">Checkout</h1>
          </div>
          <Link href="/cart" className="pl-link shrink-0">Back to bag</Link>
        </div>

        {/* Mobile / tablet: collapsible order summary at the TOP (desktop keeps the sticky sidebar) */}
        <div className="lg:hidden mb-10 bg-bone">
          <button
            type="button"
            onClick={() => setSummaryOpen((o) => !o)}
            aria-expanded={summaryOpen}
            aria-controls="co-mobile-summary"
            className="w-full flex items-center justify-between gap-3 px-5 py-4 text-left cursor-pointer"
          >
            <span className="flex items-center gap-2 text-[12px] uppercase tracking-[0.14em] text-ink">
              {summaryOpen ? "Hide order summary" : "Show order summary"}
              <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${summaryOpen ? "rotate-180" : ""}`} />
            </span>
            <span className="font-[family-name:var(--font-display)] text-[24px] leading-none text-ink tabular-nums">${money(cartTotal)}</span>
          </button>
          {summaryOpen && (
            <div id="co-mobile-summary" className="px-5 pb-6 pt-1 space-y-6 border-t border-sand">
              <div className="pt-4 space-y-6">
                {orderSummaryBody}
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-start">

          {/* Left Column: Checkout Forms (60% / 7 Cols) */}
          <div className="lg:col-span-7 space-y-10">

            {/* 1. Contact Info */}
            <section className="space-y-5">
              <div className="flex justify-between items-baseline">
                <h2 className="pl-display-s text-ink flex items-baseline gap-3"><span className="font-[family-name:var(--font-ui)] text-[12px] tracking-[0.14em] text-stone">01</span>Contact</h2>
                <Link href="/login" className="text-[13px] text-stone hover:text-ink underline underline-offset-4 decoration-sand">Log in</Link>
              </div>
              <div className="space-y-3">
                <div className="space-y-1">
                  <label htmlFor="co-email" className={labelClass}>Email Address *</label>
                  <input
                    type="email"
                    name="email"
                    id="co-email"
                    autoComplete="email"
                    inputMode="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-invalid={errors.email ? true : undefined}
                    value={formData.email}
                    onChange={handleInputChange}
                    placeholder="Email"
                    className={`${inputClass} ${errors.email ? "border-[#9b2c2c] focus:border-[#9b2c2c]" : ""}`}
                    required
                  />
                  {errors.email && <p role="alert" className="text-[12px] text-[#9b2c2c] mt-1.5">{errors.email}</p>}
                </div>
                <label className="flex items-start gap-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    name="marketingOptIn"
                    checked={marketingOptIn}
                    onChange={(e) => setMarketingOptIn(e.target.checked)}
                    className="accent-[#16120f] w-4 h-4 mt-0.5 shrink-0"
                  />
                  <span className="text-[13px] text-stone leading-relaxed">{OPT_IN_TEXT.checkout}</span>
                </label>
              </div>
            </section>

            {/* 2. Delivery Info */}
            <section className="space-y-5 pt-10 border-t border-line">
              <h2 className="pl-display-s text-ink flex items-baseline gap-3"><span className="font-[family-name:var(--font-ui)] text-[12px] tracking-[0.14em] text-stone">02</span>Delivery</h2>

              <div className="space-y-3.5">
                {/* Saved Address Selector */}
                {savedAddresses.length > 0 && (
                  <div className="space-y-1 bg-bone p-5 mb-2">
                    <label className={`${labelClass} text-ink`}>Use a saved address</label>
                    <div className="relative">
                      <ThemedSelect
                        onChange={(e) => {
                          const idx = parseInt(e.target.value);
                          if (!isNaN(idx) && savedAddresses[idx]) {
                            const addr = savedAddresses[idx];
                            const nameParts = (addr.fullName || "").trim().split(" ");
                            const firstName = nameParts[0] || "";
                            const lastName = nameParts.slice(1).join(" ") || "";
                            // Resolve the saved country to a real list entry so its states load and the saved state / city
                            // survive the "country changed" reset.
                            const savedCountry = countries.find(c => c.name.toLowerCase() === (addr.country || "").trim().toLowerCase());
                            const sameCountry = !!savedCountry && savedCountry.isoCode === formData.countryCode;
                            // Different country: its states load next and must keep the saved state / city. Same country:
                            // the state list is already loaded, so resolve the saved state's code right away.
                            if (savedCountry && !sameCountry) skipLocationResetRef.current = savedCountry.isoCode;
                            const savedState = sameCountry
                              ? states.find(st => st.name.toLowerCase() === String(addr.state || "").trim().toLowerCase())
                              : null;
                            lastStateCodeRef.current = savedState ? savedState.isoCode : "";
                            setFormData(prev => ({
                              ...prev,
                              firstName,
                              lastName,
                              street: addr.street,
                              city: addr.city,
                              state: savedState ? savedState.name : addr.state,
                              stateCode: savedState ? savedState.isoCode : "",
                              zip: addr.zip,
                              country: savedCountry ? savedCountry.name : (addr.country || ""),
                              countryCode: savedCountry ? savedCountry.isoCode : "",
                              phone: addr.phone || prev.phone
                            }));
                            setErrors({});
                          }
                        }}
                        className="w-full h-12 bg-paper border border-line px-4 text-[14px] focus:border-ink outline-none transition-colors text-ink appearance-none"
                        defaultValue=""
                      >
                        <option value="" disabled>Select a saved address...</option>
                        {savedAddresses.map((addr, idx) => (
                          <option key={idx} value={idx}>
                            {addr.fullName} — {addr.street}, {addr.city} ({addr.type})
                          </option>
                        ))}
                      </ThemedSelect>
                    </div>
                  </div>
                )}

                {/* Country Selection */}
                <SearchableDropdown
                  label="Country / Region *"
                  name="country"
                  placeholder="Search Country / Region…"
                  value={formData.country}
                  options={countries}
                  aliases={COUNTRY_ALIASES}
                  labelClass={labelClass}
                  required
                  onChange={(val, matched, committed) => {
                    const countryCode = matched ? matched.isoCode : "";
                    // Re-picking the same country (or the dropdown re-confirming it on blur) must not wipe state / city.
                    const sameCountry = countryCode === formData.countryCode;
                    if (!sameCountry) lastStateCodeRef.current = "";
                    setFormData(prev => (
                      countryCode === prev.countryCode
                        ? { ...prev, country: matched ? matched.name : val }
                        : { ...prev, country: matched ? matched.name : val, countryCode, state: "", stateCode: "", city: "" }
                    ));
                    setErrors(prev => ({ ...prev, country: "", zip: "" }));
                    // Only for a country the shopper actually chose, never mid-typing: the popup takes the focus, which
                    // made the field resolve "Ir" (on the way to "Ireland") to Iran, and "Niger" interrupted "Nigeria".
                    // While typing, the red notices below already show for a blocked exact match. Opened after this event:
                    // a country chosen with Enter would otherwise reach the popup's own Enter-to-close key handler at once.
                    if (committed && matched && isRestrictedCountry(matched.name, matched.isoCode, blockedCountries.codes)) {
                      const message = blockedCountries.message;
                      setTimeout(() => showPopup({ title: "Shipping Not Available", message, type: "error" }), 0);
                    }
                  }}
                />
                {errors.country && <p role="alert" className="text-[12px] text-[#9b2c2c] mt-1.5">{errors.country}</p>}

                {/* Names */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <label htmlFor="co-firstName" className={labelClass}>First name *</label>
                    <input
                      type="text"
                      name="firstName"
                    id="co-firstName"
                    autoComplete="given-name"
                    aria-invalid={errors.firstName ? true : undefined}
                      value={formData.firstName}
                      onChange={handleInputChange}
                      placeholder="First name"
                      className={`${inputClass} ${errors.firstName ? "border-[#9b2c2c] focus:border-[#9b2c2c]" : ""}`}
                      required
                    />
                    {errors.firstName && <p role="alert" className="text-[12px] text-[#9b2c2c] mt-1.5">{errors.firstName}</p>}
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="co-lastName" className={labelClass}>Last name *</label>
                    <input
                      type="text"
                      name="lastName"
                    id="co-lastName"
                    autoComplete="family-name"
                    aria-invalid={errors.lastName ? true : undefined}
                      value={formData.lastName}
                      onChange={handleInputChange}
                      placeholder="Last name"
                      className={`${inputClass} ${errors.lastName ? "border-[#9b2c2c] focus:border-[#9b2c2c]" : ""}`}
                      required
                    />
                    {errors.lastName && <p role="alert" className="text-[12px] text-[#9b2c2c] mt-1.5">{errors.lastName}</p>}
                  </div>
                </div>

                {/* Address */}
                <div className="space-y-1">
                  <label htmlFor="co-street" className={labelClass}>Street Address *</label>
                  <input
                    type="text"
                    name="street"
                    id="co-street"
                    autoComplete="address-line1"
                    aria-invalid={errors.street ? true : undefined}
                    value={formData.street}
                    onChange={handleInputChange}
                    placeholder="Address"
                    className={`${inputClass} ${errors.street ? "border-[#9b2c2c] focus:border-[#9b2c2c]" : ""}`}
                    required
                  />
                  {errors.street && <p role="alert" className="text-[12px] text-[#9b2c2c] mt-1.5">{errors.street}</p>}
                </div>

                {/* State / Province */}
                {states.length > 0 ? (
                  <>
                    <SearchableDropdown
                      label="State / Province *"
                      name="state"
                      placeholder="Search State / Province…"
                      value={formData.state}
                      options={states}
                      loading={loadingStates}
                      labelClass={labelClass}
                      required
                      onChange={(val, matched) => {
                        // A city the shopper already typed/selected is only dropped when they switch to a DIFFERENT real
                        // state (its city list no longer applies) - not when the same state is re-picked, re-typed or autofilled.
                        const newCode = matched ? matched.isoCode : "";
                        const switchedState = !!newCode && !!lastStateCodeRef.current && newCode !== lastStateCodeRef.current;
                        if (newCode) lastStateCodeRef.current = newCode;
                        setFormData(prev => ({
                          ...prev,
                          state: matched ? matched.name : val,
                          stateCode: newCode,
                          city: switchedState ? "" : prev.city
                        }));
                        setErrors(prev => ({ ...prev, state: "" }));
                      }}
                    />
                    {errors.state && <p role="alert" className="text-[12px] text-[#9b2c2c] mt-1.5">{errors.state}</p>}
                  </>
                ) : (
                  <div className="space-y-1">
                    <label htmlFor="co-state" className={labelClass}>State / Province</label>
                    <input
                      type="text"
                      name="state"
                      id="co-state"
                      autoComplete="address-level1"
                      value={formData.state}
                      onChange={handleInputChange}
                      placeholder="State / Province"
                      className={`${inputClass} ${errors.state ? "border-[#9b2c2c] focus:border-[#9b2c2c]" : ""}`}
                    />
                    {errors.state && <p className="text-[12px] text-[#9b2c2c] mt-1.5">{errors.state}</p>}
                  </div>
                )}

                {/* City + ZIP */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {cities.length > 0 ? (
                    <div className="space-y-1">
                      <SearchableDropdown
                        label="City *"
                        name="city"
                        placeholder="Search City…"
                        value={formData.city}
                        options={cities}
                        loading={loadingCities}
                        labelClass={labelClass}
                        required
                        onChange={(val) => {
                          setFormData(prev => ({
                            ...prev,
                            city: val
                          }));
                          setErrors(prev => ({ ...prev, city: "" }));
                        }}
                      />
                      {errors.city && <p className="text-[12px] text-[#9b2c2c] mt-1.5">{errors.city}</p>}
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <label htmlFor="co-city" className={labelClass}>City *</label>
                      <input
                        type="text"
                        name="city"
                        id="co-city"
                        autoComplete="address-level2"
                        aria-invalid={errors.city ? true : undefined}
                        value={formData.city}
                        onChange={handleInputChange}
                        placeholder="City"
                        className={`${inputClass} ${errors.city ? "border-[#9b2c2c] focus:border-[#9b2c2c]" : ""}`}
                        required
                      />
                      {errors.city && <p className="text-[12px] text-[#9b2c2c] mt-1.5">{errors.city}</p>}
                    </div>
                  )}
                  <div className="space-y-1">
                    <label htmlFor="co-zip" className={labelClass}>Postal code / ZIP {zipRequired ? <span>*</span> : <span>(optional)</span>}</label>
                    <input
                      type="text"
                      name="zip"
                    id="co-zip"
                    autoComplete="postal-code"
                    aria-invalid={errors.zip ? true : undefined}
                      value={formData.zip}
                      onChange={handleInputChange}
                      placeholder={zipRequired ? "Postal code" : "Postal code (optional)"}
                      className={`${inputClass} ${errors.zip ? "border-[#9b2c2c] focus:border-[#9b2c2c]" : ""}`}
                    />
                    {errors.zip && <p role="alert" className="text-[12px] text-[#9b2c2c] mt-1.5">{errors.zip}</p>}
                  </div>
                </div>

                {/* County */}
                <div className="space-y-1">
                  <label htmlFor="co-county" className={labelClass}>County / District</label>
                  <input
                    type="text"
                    name="county"
                    id="co-county"
                    aria-invalid={errors.county ? true : undefined}
                    value={formData.county}
                    onChange={handleInputChange}
                    placeholder="County (optional)"
                    className={inputClass}
                  />
                </div>

                {/* Phone */}
                <div className="space-y-1">
                  <label htmlFor="co-phone" className={labelClass}>Phone *</label>
                  <input
                    type="tel"
                    name="phone"
                    id="co-phone"
                    autoComplete="tel"
                    inputMode="tel"
                    aria-invalid={errors.phone ? true : undefined}
                    value={formData.phone}
                    onChange={handleInputChange}
                    placeholder="Phone"
                    className={`${inputClass} ${errors.phone ? "border-[#9b2c2c] focus:border-[#9b2c2c]" : ""}`}
                    required
                  />
                  {errors.phone && <p role="alert" className="text-[12px] text-[#9b2c2c] mt-1.5">{errors.phone}</p>}
                </div>

                {/* Customer Note */}
                <div className="space-y-1">
                  <label htmlFor="co-customerNote" className={labelClass}>Order notes (optional)</label>
                  <textarea
                    name="customerNote"
                    id="co-customerNote"
                    aria-invalid={errors.customerNote ? true : undefined}
                    value={formData.customerNote}
                    onChange={handleInputChange}
                    placeholder="Notes about your order..."
                    rows={2}
                    className={`${inputClass} h-auto py-3 resize-none`}
                  />
                </div>
              </div>
            </section>

            {/* 3. Shipping Method */}
            <section className="space-y-5 pt-10 border-t border-line">
              <h2 className="pl-display-s text-ink flex items-baseline gap-3"><span className="font-[family-name:var(--font-ui)] text-[12px] tracking-[0.14em] text-stone">03</span>Shipping method</h2>
              {isRestricted ? (
                <div className="border border-[#e8c9c4] bg-[#f8ecea] p-5" role="alert">
                  <p className="text-[14px] font-medium text-[#7f2a22]">Shipping Unavailable</p>
                  <p className="text-[13px] text-[#7f2a22] mt-1">{blockedCountries.message}</p>
                </div>
              ) : isFreeOrder ? (
                <div className="border border-ink p-5 flex items-center justify-between">
                  <p className="text-[14px] text-ink">Free shipping</p>
                  <span className="text-[14px] text-ink">Free</span>
                </div>
              ) : !shippingEnabled ? (
                <div className="border border-ink p-5 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 bg-bone text-ink flex items-center justify-center">
                      <Truck className="w-4 h-4" strokeWidth={1.5} />
                    </div>
                    <div>
                      <p className="text-[14px] text-ink">Free delivery</p>
                      <p className="text-[12px] text-stone">Free delivery on all orders</p>
                    </div>
                  </div>
                  <span className="text-[14px] text-ink">
                    Free
                  </span>
                </div>
              ) : (
                <>
              {loadingRates && (
                <div className="flex items-center gap-2 py-3 text-[13px] text-stone" role="status">
                  <Loader2 className="w-4 h-4 animate-spin text-ink" strokeWidth={1.5} />
                  <span>Calculating shipping rates...</span>
                </div>
              )}
              {!loadingRates && shippingRates.length === 0 && (
                shippingRatesFetched ? (
                  // Rates came back empty: no shipping method is set up for this address, and the server charges
                  // nothing for shipping then. Countries the store refuses are the blocked countries (notice above).
                  <div className="border border-ink p-5 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 bg-bone text-ink flex items-center justify-center">
                        <Truck className="w-4 h-4" strokeWidth={1.5} />
                      </div>
                      <p className="text-[14px] text-ink">Free delivery</p>
                    </div>
                    <span className="text-[14px] text-ink">Free</span>
                  </div>
                ) : (
                  <p className="text-[13px] text-stone">Enter your delivery address above to see shipping options.</p>
                )
              )}
              {shippingRates.length > 0 && (
                <div className="border border-line divide-y divide-line">
                  {shippingRates.map((rate) => (
                    <label
                      key={rate.methodId}
                      className={`flex items-center justify-between gap-4 p-5 cursor-pointer transition-colors ${selectedShipping?.methodId === rate.methodId ? "bg-bone" : "hover:bg-bone/50"
                        }`}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="radio"
                          name="shippingMethod"
                          checked={selectedShipping?.methodId === rate.methodId}
                          onChange={() => { setSelectedShipping(rate); rememberShippingChoice(rate.methodId); }}
                          className="accent-[#16120f] w-4 h-4"
                        />
                        <div>
                          <p className="text-[14px] text-ink">{rate.methodName}</p>
                          {rate.description && <p className="text-[12px] text-stone">{rate.description}</p>}
                        </div>
                      </div>
                      <span className="text-[14px] text-ink tabular-nums shrink-0">
                        {rate.cost === 0 ? "Free" : `${money(rate.cost)}`}
                      </span>
                    </label>
                  ))}
                </div>
              )}
                </>
              )}
            </section>

            {/* 4. Payment Method */}
            <section className="space-y-5 pt-10 border-t border-line">
              <h2 className="pl-display-s text-ink flex items-baseline gap-3"><span className="font-[family-name:var(--font-ui)] text-[12px] tracking-[0.14em] text-stone">04</span>Payment</h2>
              {isRestricted ? (
                <div className="border border-[#e8c9c4] bg-[#f8ecea] p-5" role="alert">
                  <p className="text-[14px] font-medium text-[#7f2a22]">Checkout Unavailable</p>
                  <p className="text-[13px] text-[#7f2a22] mt-1">{blockedCountries.message}</p>
                </div>
              ) : !requiredFieldsFilled && !clientSecret ? (
                <div className="bg-bone p-5">
                  <p className="text-[14px] text-ink">Complete your contact &amp; delivery details above</p>
                  <p className="text-[13px] text-stone mt-1">Payment options will appear once your name, email, address, and phone number are filled in.</p>
                </div>
              ) : isFreeOrder ? (
                <div className="bg-bone p-5">
                  <p className="text-[14px] text-ink">No payment required</p>
                  <p className="text-[13px] text-stone mt-1">Your order total is $0 — nothing to charge.</p>
                </div>
              ) : (
                <>
              <div className="border border-line divide-y divide-line">
                {cardMethodEnabled && (
                  <label
                    className={`flex items-center justify-between p-5 cursor-pointer transition-colors ${paymentMethod === "card" ? "bg-bone" : "hover:bg-bone/50"}`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="paymentMethod"
                        checked={paymentMethod === "card"}
                        onChange={() => pickPayment("card")}
                        className="accent-[#16120f] w-4 h-4"
                      />
                      <div className="flex items-center gap-3">
                        <CreditCard className="w-5 h-5 text-ink shrink-0" strokeWidth={1.5} />
                        <span className="text-[14px] text-ink">
                          Card, Apple Pay or Google Pay
                          <small className="block text-[12px] text-stone">Apple Pay and Google Pay show when your device supports them.</small>
                        </span>
                      </div>
                    </div>
                  </label>
                )}
                {codMethodEnabled && (
                  <label
                    className={`flex items-center justify-between p-5 cursor-pointer transition-colors ${paymentMethod === "cod" ? "bg-bone" : "hover:bg-bone/50"}`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="paymentMethod"
                        checked={paymentMethod === "cod"}
                        onChange={() => pickPayment("cod")}
                        className="accent-[#16120f] w-4 h-4"
                      />
                      <div className="flex items-center gap-3">
                        <Truck className="w-5 h-5 text-ink shrink-0" strokeWidth={1.5} />
                        <span className="text-[14px] text-ink">Cash on delivery</span>
                      </div>
                    </div>
                  </label>
                )}
              </div>

              {/* Stays mounted (just hidden) while Cash on Delivery is selected, so card details already typed survive a switch. */}
              {cardMethodEnabled && (
                <div className={paymentMethod === "card" ? "pt-1" : "hidden"}>
                  {!clientSecret && !formValid && (
                    <p className="text-[13px] text-stone bg-bone p-4">
                      Fill in and correct the details above to load secure card payment.
                    </p>
                  )}
                  {!clientSecret && formValid && !paymentIntentError && (
                    <div className="space-y-3 border border-line p-5" aria-busy="true">
                      <div className="w-full h-12 bg-bone animate-pulse" />
                      <div className="w-full h-12 bg-bone animate-pulse" />
                      <div className="w-2/3 h-12 bg-bone animate-pulse" />
                    </div>
                  )}
                  {!loadingClientSecret && paymentIntentError && (
                    <div role="alert" className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 border border-[#e8c9c4] bg-[#f8ecea] p-4 mb-3">
                      <p className="flex-1 text-[13px] text-[#7f2a22]">{paymentIntentError}</p>
                      <button
                        type="button"
                        onClick={retryPaymentIntent}
                        className="shrink-0 min-h-[36px] px-4 border border-[#7f2a22] text-[11px] uppercase tracking-[0.14em] text-[#7f2a22] hover:bg-[#7f2a22] hover:text-paper transition-colors cursor-pointer"
                      >
                        Try again
                      </button>
                    </div>
                  )}
                  {clientSecret && (
                    <Elements stripe={stripePromise} options={elementsOptions}>
                      <StripePaymentForm
                        returnUrl={`${typeof window !== "undefined" ? window.location.origin : ""}/checkout/success?idempotencyKey=${idempotencyKey}`}
                        idempotencyKey={idempotencyKey}
                        onValidate={finalizeAndValidateForPayment}
                        onBeforeSubmit={() => {
                          if (!hasFiredPayment.current) {
                            hasFiredPayment.current = true;
                            trackAddPaymentInfo(cartItems, cartTotal || cartSubtotal || 0, "Card");
                          }
                        }}
                        onPaymentAttempt={markPaymentSubmitted}
                        onPaymentSuccess={discardCheckoutDraft}
                        onReportError={reportCheckoutError}
                        refreshKey={intentVersion}
                        securitySlot={paymentMethod === "card" ? securityCheck : null}
                        disabled={loadingClientSecret || isProcessing}
                      />
                    </Elements>
                  )}
                </div>
              )}
                </>
              )}

            </section>

            {/* Submit Action (Cash on Delivery / free order only — Card has its own submit button above) */}
            {!isRestricted && requiredFieldsFilled && (isFreeOrder || paymentMethod === "cod") && (
              <div className="space-y-4">
                {securityCheck}
                <button
                  type="button"
                  onClick={handlePayment}
                  disabled={isProcessing || !cartItems || cartItems.length === 0}
                  className="pl-btn pl-btn-primary pl-btn-block h-14 disabled:opacity-50"
                >
                  <span>Place order</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Right Column: Order Summary (40% / 5 Cols) - STICKY */}
          <aside className="hidden lg:block lg:col-span-5 bg-bone p-8 xl:p-10 space-y-7 lg:sticky lg:top-28 self-start" aria-labelledby="co-summary-title">
            <h2 id="co-summary-title" className="pl-display-s text-ink">Order summary</h2>

            {orderSummaryBody}

            {/* Security & Trust Badges */}
            <div className="pt-6 border-t border-sand space-y-4">
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-[18px] h-[18px] shrink-0 text-ink mt-0.5" strokeWidth={1.5} />
                <div>
                  <p className="text-[13px] font-medium text-ink">Secure payment</p>
                  <p className="text-[12px] text-stone">Your details are encrypted and processed securely.</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Truck className="w-[18px] h-[18px] shrink-0 text-ink mt-0.5" strokeWidth={1.5} />
                <div>
                  <p className="text-[13px] font-medium text-ink">Tracked delivery</p>
                  <p className="text-[12px] text-stone">Packed with care and shipped by trusted carriers.</p>
                </div>
              </div>
            </div>
          </aside>

        </div>
      </div>
    </div>
  );
}
