"use client";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { Check, ArrowRight, Printer, Loader2, Calendar, MapPin, CreditCard, ShoppingBag, Truck, Mail, ChevronDown, AlertTriangle, Clock, ExternalLink, Package } from "lucide-react";
import { useCart } from "@/context/CartContext";
import { IDEMPOTENCY_STORAGE_KEY } from "@/lib/checkoutStorage";
import { trackPurchase } from "@/lib/analytics";

const POLL_INTERVAL_MS = 1500;
const POLL_MAX_ATTEMPTS = 20;

// The store has no per-method delivery-time data (shipping methods carry no estimate), so the only delivery promise it
// makes is the one on the product page: ProductMainSection's "Delivered between <date> – <date>", which is 15 to 20
// calendar days out. Mirror that exact window, anchored to the day the order was placed, so the two pages never
// disagree. Returns "" (the line is hidden) when the order date is unknown. Keep in step with ProductMainSection.
const DELIVERY_MIN_DAYS = 15;
const DELIVERY_MAX_DAYS = 20;

function getEstimatedDelivery(orderDate) {
  const placed = orderDate ? new Date(orderDate) : null;
  if (!placed || Number.isNaN(placed.getTime())) return "";

  const start = new Date(placed);
  start.setDate(start.getDate() + DELIVERY_MIN_DAYS);
  const end = new Date(placed);
  end.setDate(end.getDate() + DELIVERY_MAX_DAYS);

  const fmt = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const yearSuffix = end.getFullYear() !== placed.getFullYear() ? ` ${end.getFullYear()}` : "";
  return `${fmt(start)} – ${fmt(end)}${yearSuffix}`;
}

// Status screens (loading, failed, timeout, nothing to show): one calm centred block on paper.
function StatusScreen({ icon, eyebrow, title, children, actions }) {
  return (
    <div className="min-h-[70vh] bg-paper text-ink flex items-center justify-center px-6 py-20">
      <div className="max-w-md w-full text-center flex flex-col items-center">
        {icon && <div className="w-14 h-14 rounded-full border border-line flex items-center justify-center mb-6">{icon}</div>}
        {eyebrow && <p className="pl-eyebrow mb-3">{eyebrow}</p>}
        <h1 className="pl-display-m text-ink">{title}</h1>
        {children && <div className="mt-4 space-y-2 text-[15px] text-stone leading-relaxed">{children}</div>}
        {actions && <div className="mt-8 flex flex-wrap gap-3 justify-center">{actions}</div>}
      </div>
    </div>
  );
}

export default function SuccessPage() {
  const { clearCart } = useCart();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [orderNumber, setOrderNumber] = useState("");
  const [error, setError] = useState(null);
  const [showMobileSummary, setShowMobileSummary] = useState(false);
  const [pollStatus, setPollStatus] = useState(null); // null | "polling" | "failed" | "timeout"
  const [pollError, setPollError] = useState("");

  // GA4 Event: purchase
  const hasFiredPurchase = useRef(false);
  useEffect(() => {
    if (order && !hasFiredPurchase.current) {
      hasFiredPurchase.current = true;
      trackPurchase({
        ...order,
        orderNumber: order.orderNumber || orderNumber
      });
    }
  }, [order, orderNumber]);

  useEffect(() => {
    let cancelled = false;

    const pollOrderStatus = async (idemKey) => {
      for (let attempt = 0; attempt < POLL_MAX_ATTEMPTS; attempt++) {
        if (cancelled) return;
        try {
          const res = await fetch(`/api/checkout/status?idempotencyKey=${encodeURIComponent(idemKey)}`);
          const data = await res.json();
          if (cancelled) return;

          if (data.success && data.status === "succeeded") {
            try { sessionStorage.removeItem(IDEMPOTENCY_STORAGE_KEY); } catch (e) { }
            clearCart();
            if (data.orderNumber) setOrderNumber(data.orderNumber);

            try {
              const orderRes = await fetch(`/api/order-tracking/${data.orderId}?k=${encodeURIComponent(data.trackingKey || "")}`);
              const orderData = await orderRes.json();
              if (cancelled) return;
              if (orderData.success && orderData.order) {
                setOrder(orderData.order);
              } else {
                setError("Could not retrieve order details.");
              }
            } catch (err) {
              console.error("Error fetching order:", err);
              if (!cancelled) setError("Failed to fetch order details.");
            }

            if (!cancelled) {
              setPollStatus(null);
              setLoading(false);
            }
            return;
          }

          if (data.success && data.status === "failed") {
            try { sessionStorage.removeItem(IDEMPOTENCY_STORAGE_KEY); } catch (e) { }
            setPollStatus("failed");
            setPollError(data.error || "Your payment could not be completed.");
            setLoading(false);
            return;
          }
        } catch (err) {
          console.error("Error polling checkout status:", err);
        }

        if (cancelled) return;
        await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
      }

      if (!cancelled) {
        setPollStatus("timeout");
        setLoading(false);
      }
    };

    Promise.resolve().then(async () => {
      if (cancelled) return;
      const params = new URLSearchParams(window.location.search);
      const id = params.get("id");
      const orderNum = params.get("orderNumber");

      if (orderNum) {
        setOrderNumber(orderNum);
      }

      // Only the order's own id can fetch its details: the order number is just shown on the page (the tracking API
      // rejects order numbers, which are sequential and guessable).
      const lookupKey = id;

      if (lookupKey) {
        try {
          const res = await fetch(`/api/order-tracking/${lookupKey}?k=${encodeURIComponent(params.get("k") || "")}`);
          const data = await res.json();
          if (cancelled) return;
          if (data.success && data.order) {
            setOrder(data.order);
          } else {
            setError("Could not retrieve order details.");
          }
        } catch (err) {
          console.error("Error fetching order:", err);
          if (!cancelled) setError("Failed to fetch order details.");
        } finally {
          if (!cancelled) setLoading(false);
        }
        return;
      }

      let idemKey = params.get("idempotencyKey");
      if (!idemKey) {
        try {
          idemKey = sessionStorage.getItem(IDEMPOTENCY_STORAGE_KEY);
        } catch (e) { }
      }

      if (idemKey) {
        setPollStatus("polling");
        pollOrderStatus(idemKey);
        return;
      }

      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [clearCart]);

  const handlePrint = () => {
    window.print();
  };

  if (loading) {
    return (
      <StatusScreen
        icon={<Loader2 className="w-6 h-6 animate-spin text-ink" strokeWidth={1.5} />}
        title={pollStatus === "polling" ? "Finalising your order…" : "Loading your order…"}
      >
        {pollStatus === "polling" && (
          <p>We&apos;re confirming your payment and creating your order. This should only take a few seconds.</p>
        )}
      </StatusScreen>
    );
  }

  if (pollStatus === "failed") {
    return (
      <StatusScreen
        icon={<AlertTriangle className="w-6 h-6 text-[#9b2c2c]" strokeWidth={1.5} />}
        title="We couldn't complete your order"
        actions={
          <Link href="/checkout" className="pl-btn pl-btn-primary">
            Return to checkout <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
          </Link>
        }
      >
        <p className="text-ink">{pollError}</p>
        <p className="text-[13px]">Any payment taken has been automatically refunded. Your bag has not been cleared.</p>
      </StatusScreen>
    );
  }

  if (pollStatus === "timeout") {
    return (
      <StatusScreen
        icon={<Clock className="w-6 h-6 text-ink" strokeWidth={1.5} />}
        title="This is taking longer than expected"
        actions={
          <>
            <Link href="/profile" className="pl-btn pl-btn-primary">Check my orders</Link>
            <Link href="/shop" className="pl-btn pl-btn-secondary">Continue shopping</Link>
          </>
        }
      >
        <p>Your payment may still be processing. Please check your email for a confirmation, or contact us if you don&apos;t hear back shortly.</p>
      </StatusScreen>
    );
  }

  // The order details could not be loaded (the lookup failed, or this page was opened without an order to look up).
  // Never show the "Thank you, <name>" confirmation card in that case: it would imply we have data we do not have.
  if (!order) {
    const hasOrderReference = !!(orderNumber || error);
    return (
      <StatusScreen
        icon={<AlertTriangle className="w-6 h-6 text-ink" strokeWidth={1.5} />}
        title={hasOrderReference ? "We could not load your order details" : "No order to show"}
        actions={
          <>
            <Link href="/track-order" className="pl-btn pl-btn-primary">Track order</Link>
            <Link href="/shop" className="pl-btn pl-btn-secondary">Continue shopping</Link>
          </>
        }
      >
        {hasOrderReference ? (
          <p>
            We could not load your order details, but your order was received.
            {orderNumber ? <> Your order number is <span className="text-ink">{orderNumber}</span>.</> : null}
            {" "}Check your email or use Track order.
          </p>
        ) : (
          <p>We could not find an order to display. If you have just placed an order, check your email for the confirmation or use Track order.</p>
        )}
      </StatusScreen>
    );
  }

  const customerName = order.shippingAddress?.fullName || "Valued Customer";
  const firstName = String(customerName).trim().split(/\s+/)[0] || customerName;
  const estimatedDelivery = getEstimatedDelivery(order.createdAt);
  const shownOrderNumber = orderNumber || order?.orderNumber;
  const money = (n) => `$${Number(n || 0).toLocaleString()}`;

  const summaryItems = (
    <ul className="divide-y divide-sand max-h-[420px] print:max-h-none overflow-y-auto print:overflow-visible pr-2 custom-scrollbar">
      {order.items.map((item, idx) => (
        <li key={idx} className="flex gap-4 items-start py-4 first:pt-0 last:pb-0">
          <div className="relative shrink-0 w-16 aspect-[4/5] bg-paper">
            <img src={item.image || "/placeholder.jpg"} alt={item.name} className="w-full h-full object-cover" />
            <span className="absolute -top-2 -right-2 bg-ink text-paper rounded-full w-5 h-5 flex items-center justify-center text-[10px] font-medium z-10" aria-label={`Quantity ${item.quantity}`}>
              {item.quantity}
            </span>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[14px] leading-snug text-ink">{item.name}</p>
            {item.selectedVariant?.title && (
              <p className="text-[12px] text-stone mt-0.5">{item.selectedVariant.title}</p>
            )}
          </div>
          <p className="text-[14px] text-ink tabular-nums shrink-0">{money(item.priceAtPurchase)}</p>
        </li>
      ))}
    </ul>
  );

  const summaryTotals = (
    <dl className="space-y-3 pt-6 border-t border-sand text-[14px] text-ink">
      <div className="flex justify-between items-center">
        <dt className="text-stone">Subtotal</dt>
        <dd className="tabular-nums">{money(order.financials.subtotal)}</dd>
      </div>
      {order.financials.discountTotal > 0 && (
        <div className="flex justify-between items-center text-brass">
          <dt>Discount</dt>
          <dd className="tabular-nums">{"−"}{money(order.financials.discountTotal)}</dd>
        </div>
      )}
      {order.financials.affiliateDiscountAmount > 0 && (
        <div className="flex justify-between items-center text-brass">
          <dt>Referral discount</dt>
          <dd className="tabular-nums">{"−"}{money(order.financials.affiliateDiscountAmount)}</dd>
        </div>
      )}
      <div className="flex justify-between items-center">
        <dt className="text-stone">Shipping</dt>
        <dd className="tabular-nums">{order.financials.shippingCost === 0 ? "Free" : money(order.financials.shippingCost)}</dd>
      </div>
      <div className="pt-5 mt-2 flex justify-between items-baseline border-t border-sand">
        <dt className="text-[12px] uppercase tracking-[0.14em] text-ink">Total paid</dt>
        <dd className="font-[family-name:var(--font-display)] text-[34px] leading-none text-ink tabular-nums">{money(order.financials.total)}</dd>
      </div>
    </dl>
  );

  const nextSteps = [
    { icon: Mail, title: "Confirmation on its way", text: "We've emailed your receipt and order details. Check your spam folder if it isn't there in a few minutes." },
    { icon: Package, title: "Made and packed by hand", text: "Our workshop prepares your piece and checks it before it leaves." },
    { icon: Truck, title: "Tracked to your door", text: estimatedDelivery ? `We'll email tracking when it ships. Estimated delivery ${estimatedDelivery}.` : "We'll email tracking as soon as it ships." },
  ];

  return (
    <div className="bg-paper min-h-screen print:min-h-0 text-ink selection:bg-ink selection:text-paper print:pb-0">

      {/* Printable Area Styling */}
      <style jsx global>{`
        @media print {
          html, body {
            background-color: white !important;
            color: black !important;
            height: auto !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: visible !important;
          }
          .no-print {
            display: none !important;
          }
          .print-full-width {
            width: 100% !important;
            max-width: 100% !important;
            grid-column: span 12 / span 12 !important;
            border: none !important;
            padding: 0 !important;
            margin: 0 !important;
          }
          .print-avoid-break {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
        }
      `}</style>

      <div className="pl-container pt-12 pb-20 md:pt-20 md:pb-28 print:py-0 print:my-0">

        {/* Confirmation */}
        <header className="max-w-2xl border-b border-line pb-10 mb-10 md:pb-12 md:mb-12">
          <div className="flex items-center gap-3 mb-6">
            <span className="w-9 h-9 rounded-full bg-ink text-paper flex items-center justify-center shrink-0">
              <Check className="w-4 h-4" strokeWidth={2} />
            </span>
            <p className="pl-eyebrow">Order {shownOrderNumber ? `#${shownOrderNumber}` : "confirmed"}</p>
          </div>
          <h1 className="pl-display-l text-ink">Thank you, {firstName}.</h1>
          <p className="pl-body mt-4 text-stone max-w-xl">
            Your order is confirmed and we&apos;re preparing it now. A confirmation email is on its way to you.
          </p>
          <dl className="mt-8 flex flex-wrap gap-x-10 gap-y-4 text-[14px]">
            <div>
              <dt className="text-[12px] text-stone mb-1 inline-flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" strokeWidth={1.5} />Order date</dt>
              <dd className="text-ink">{order ? new Date(order.createdAt).toLocaleDateString() : new Date().toLocaleDateString()}</dd>
            </div>
            {estimatedDelivery && (
              <div>
                <dt className="text-[12px] text-stone mb-1 inline-flex items-center gap-1.5"><Truck className="w-3.5 h-3.5" strokeWidth={1.5} />Estimated delivery</dt>
                <dd className="text-ink">{estimatedDelivery}</dd>
              </div>
            )}
            <div>
              <dt className="text-[12px] text-stone mb-1">Total</dt>
              <dd className="text-ink tabular-nums">{money(order.financials.total)}</dd>
            </div>
          </dl>
        </header>

        {/* Phone: the summary folds under one line */}
        <div className="lg:hidden bg-bone mb-10 no-print">
          <button
            type="button"
            onClick={() => setShowMobileSummary(!showMobileSummary)}
            aria-expanded={showMobileSummary}
            aria-controls="success-mobile-summary"
            className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <span className="flex items-center gap-2 text-[12px] uppercase tracking-[0.14em] text-ink">
              <ShoppingBag className="w-4 h-4" strokeWidth={1.5} />
              {showMobileSummary ? "Hide order summary" : "Show order summary"}
              <ChevronDown className={`w-4 h-4 transition-transform ${showMobileSummary ? "rotate-180" : ""}`} />
            </span>
            <span className="font-[family-name:var(--font-display)] text-[24px] leading-none text-ink tabular-nums">{money(order.financials.total)}</span>
          </button>
          {showMobileSummary && (
            <div id="success-mobile-summary" className="px-5 pb-6 pt-5 border-t border-sand space-y-6">
              {summaryItems}
              {summaryTotals}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-start print:block">

          {/* Left: next steps, details, actions */}
          <div className="lg:col-span-7 space-y-12 print-full-width">

            {/* What happens next */}
            <section className="no-print" aria-labelledby="next-steps-title">
              <h2 id="next-steps-title" className="pl-display-s text-ink mb-6">What happens next</h2>
              <ol className="grid gap-px bg-line border border-line sm:grid-cols-3">
                {nextSteps.map((step, i) => (
                  <li key={step.title} className="bg-paper p-5 md:p-6">
                    <div className="flex items-center justify-between mb-5">
                      <step.icon className="w-5 h-5 text-ink" strokeWidth={1.5} aria-hidden="true" />
                      <span className="text-[12px] tracking-[0.14em] text-stone">0{i + 1}</span>
                    </div>
                    <p className="text-[14px] font-medium text-ink">{step.title}</p>
                    <p className="text-[13px] text-stone mt-1.5 leading-relaxed">{step.text}</p>
                  </li>
                ))}
              </ol>
            </section>

            {/* Shipping & Payment Details */}
            <section className="print-avoid-break" aria-labelledby="order-details-title">
              <h2 id="order-details-title" className="pl-display-s text-ink mb-6">Order details</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 print:grid-cols-2 border-t border-line pt-6">
                {/* Shipping Address */}
                <div>
                  <h3 className="text-[12px] text-stone mb-3 inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} /> Shipping address
                  </h3>
                  <address className="not-italic text-[14px] text-ink leading-relaxed">
                    <p>{order.shippingAddress.fullName}</p>
                    <p>{order.shippingAddress.street}</p>
                    <p>{order.shippingAddress.city}, {order.shippingAddress.state} {order.shippingAddress.zip}</p>
                    <p>{order.shippingAddress.country}</p>
                    <p className="text-stone mt-1">{order.shippingAddress.phone}</p>
                  </address>
                </div>

                {/* Payment Method. The order only stores one address (the shipping address), so there is no separate
                    billing address to show; the old block here just repeated the shipping address. */}
                <div>
                  <h3 className="text-[12px] text-stone mb-3 inline-flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} /> Payment
                  </h3>
                  <div className="text-[14px] text-ink leading-relaxed">
                    <p>{order.payment?.method || "Cash on Delivery"}</p>
                    <p className="text-stone">Status: <span className="text-ink capitalize">{order.payment?.status || "Pending"}</span></p>
                    {order.payment?.receiptUrl && (
                      // Stripe's receipt page refuses to be framed, so it opens in a new tab.
                      <a
                        href={order.payment.receiptUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="no-print pl-link inline-flex items-center gap-1.5 mt-3"
                      >
                        View receipt <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* Action Buttons */}
            <div className="flex flex-wrap gap-3 no-print">
              <Link href="/shop" className="pl-btn pl-btn-primary">
                Continue shopping <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
              </Link>
              <Link href="/profile" className="pl-btn pl-btn-secondary">Track order</Link>
              <button type="button" onClick={handlePrint} className="pl-btn pl-btn-secondary">
                <Printer className="w-4 h-4" strokeWidth={1.5} /> Print
              </button>
            </div>

            <p className="text-[13px] text-stone no-print">
              Questions about your order? <Link href="/contact" className="pl-link">Contact us</Link>
              {shownOrderNumber ? <> and quote order #{shownOrderNumber}.</> : "."}
            </p>
          </div>

          {/* Right: order summary (desktop; stacks under the details when printed) */}
          <aside className="hidden lg:block print:block lg:col-span-5 bg-bone print:bg-white p-8 xl:p-10 print:p-0 print:pt-6 print:border-t print:border-line space-y-7 lg:sticky lg:top-28 print:static print:col-span-12 print:w-full print:mt-8 self-start print-avoid-break" aria-labelledby="success-summary-title">
            <h2 id="success-summary-title" className="pl-display-s text-ink">Order summary</h2>
            {summaryItems}
            {summaryTotals}
          </aside>

        </div>
      </div>
    </div>
  );
}
