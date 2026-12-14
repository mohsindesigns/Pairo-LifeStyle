import crypto from "crypto";
import QueueService from "@/lib/queue";
import { recordSystemEvent } from "@/lib/systemLog";
import dbConnect from "@/lib/db";

/**
 * Pairo Lifestyle CRM Webhook Dispatcher
 * Automatically pushes order events to an external CRM endpoint.
 * Configured via:
 * - CRM_WEBHOOK_URL: target URL (e.g. https://crm.yourdomain.com/api/webhooks/pairo/order)
 * - CRM_WEBHOOK_SECRET: shared secret for HMAC-SHA256 signature verification
 * Each delivery carries a unique `id` (also the X-Pairo-Delivery header) so the CRM can ignore a retry it already handled,
 * and an `origin` ("crm", "admin", "website", "customer", "system") so the CRM can skip changes it made itself.
 */
const MAX_REASON_LENGTH = 500;

/**
 * Why the CRM refused a delivery, for the server log: the status and the start of its reply, on one line. Email addresses
 * and long numbers (phones, card-like digits) are masked in case the CRM quotes the order back.
 */
export function crmRejectionMessage(status, body = "") {
  const reason = String(body || "")
    .replace(/\s+/g, " ")
    .replace(/[^\s"'<>@,;:]+@[^\s"'<>@,;:]+\.[a-z]{2,}/gi, "[email]")
    .replace(/\+?\d[\d\s().-]{7,}\d/g, "[number]")
    .trim();
  const shown = reason.length > MAX_REASON_LENGTH ? `${reason.slice(0, MAX_REASON_LENGTH)}…` : reason;
  return `CRM webhook responded with HTTP ${status}: ${shown || "(empty reply)"}`;
}

export async function dispatchOrderToCRM(event, order, opts = {}) {
  if (!order || !order.orderNumber) {
    return;
  }

  const webhookUrl = process.env.CRM_WEBHOOK_URL;
  if (!webhookUrl) {
    // CRM webhook not configured, skip silently
    return;
  }

  const webhookSecret = process.env.CRM_WEBHOOK_SECRET || process.env.CRM_API_KEY || "pairo-crm-secret";

  const deliveryId = crypto.randomUUID();
  const payload = {
    id: deliveryId,
    event,
    origin: opts.origin || "system",
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || "development",
    data: {
      orderId: order._id?.toString(),
      orderNumber: order.orderNumber,
      status: order.status,
      isDeleted: Boolean(order.isDeleted),
      deletedAt: order.deletedAt || null,
      ...(opts.extra || {}),
      tracking: {
        number: order.tracking?.number || null,
        carrier: order.tracking?.carrier || null,
        url: order.tracking?.url || null,
        updatedAt: order.tracking?.updatedAt || null,
      },
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      customer: {
        userId: order.customer?.userId?.toString() || null,
        email: order.customer?.email || "",
        isGuest: Boolean(order.customer?.isGuest),
        ipAddress: order.customer?.ipAddress || "",
      },
      shippingAddress: {
        fullName: order.shippingAddress?.fullName || "",
        street: order.shippingAddress?.street || "",
        city: order.shippingAddress?.city || "",
        state: order.shippingAddress?.state || "",
        zip: order.shippingAddress?.zip || "",
        country: order.shippingAddress?.country || "",
        phone: order.shippingAddress?.phone || "",
      },
      financials: {
        subtotal: order.financials?.subtotal || 0,
        shippingCost: order.financials?.shippingCost || 0,
        tax: order.financials?.tax || 0,
        discountTotal: order.financials?.discountTotal || 0,
        total: order.financials?.total || 0,
        currency: order.financials?.currency || "USD",
        promoCode: order.financials?.promoCode || null,
      },
      payment: {
        method: order.payment?.method || "Cash on Delivery",
        status: order.payment?.status || "Pending",
        provider: order.payment?.provider || null,
        stripePaymentIntentId: order.payment?.stripePaymentIntentId || null,
        paidAt: order.payment?.paidAt || null,
        refundedAmount: order.payment?.refundedAmount || 0,
      },
      items: (order.items || [])
        .filter(Boolean)
        .map((item) => ({
          productId: item.productId?.toString?.() || item.productId || null,
          name: item.name || "Product",
          slug: item.slug || "",
          sku: item.sku || null,
          image: item.image || "",
          priceAtPurchase: item.priceAtPurchase || 0,
          quantity: item.quantity || 1,
          selectedVariant: item.selectedVariant || null,
          madeToMeasure: item.madeToMeasure?.enabled ? item.madeToMeasure : null,
          customization: item.customization?.enabled ? item.customization : null,
        })),
      customJacketSnapshot: order.customJacketSnapshot || null,
      affiliateReferralCode: order.affiliateReferralCode || null,
      customerNote: order.customerNote || null,
      timeline: order.timeline || [],
    },
  };

  const payloadString = JSON.stringify(payload);
  const signature = crypto
    .createHmac("sha256", webhookSecret)
    .update(payloadString)
    .digest("hex");

  QueueService.push(
    `CRM_DISPATCH_${event}_${order.orderNumber}_${deliveryId}`,
    async () => {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "Pairo-Lifestyle-Webhook/1.0",
          "X-Pairo-Signature": `sha256=${signature}`,
          "X-Pairo-Event": event,
          "X-Pairo-Delivery": deliveryId,
        },
        body: payloadString,
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        // The reply says what the CRM didn't accept; without it the log only ever showed the status code.
        const reply = await response.text().catch(() => "");
        throw new Error(crmRejectionMessage(response.status, reply));
      }

      try {
        await dbConnect();
        await recordSystemEvent({
          event: "CRM_WEBHOOK_DISPATCH_SUCCESS",
          referenceId: order._id?.toString() || order.orderNumber,
          severity: "info",
          message: `Successfully pushed order ${order.orderNumber} to CRM (${event})`,
        });
      } catch (_) {}
    },
    { retries: 3, referenceId: order._id?.toString() || order.orderNumber }
  );
}
