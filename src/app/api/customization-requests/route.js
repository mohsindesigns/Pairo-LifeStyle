import dbConnect from "@/lib/db";
import Order from "@/models/Order";
import { getNextOrderNumber } from "@/lib/orderNumber";
import mongoose from "mongoose";
import { sendCustomOrderConfirmation, sendAdminCustomOrderNotification } from "@/lib/email";
import { NextResponse } from "next/server";
import Product from "@/models/Product";
import { resolveIpLocation } from "@/lib/geoIp";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { getStoreCurrency } from "@/lib/storeCurrency-server";

// [field, label, required, max length]
const ADDRESS_RULES = [
  ["street", "Street address", true, 200],
  ["city", "City", true, 80],
  ["state", "State / Province", false, 80],
  ["zip", "ZIP / Postal code", true, 20],
  ["country", "Country", true, 60],
];
const stripTags = (s) => String(s).replace(/<\/?[^>]+(>|$)/g, "");

export async function POST(req) {
  try {
    // Public form: 5 requests a minute per IP.
    const rateCheck = await checkRateLimit(req, { limit: 5, window: 60, keyPrefix: "CUSTOMIZATION_REQUEST" });
    if (!rateCheck.success) {
      return NextResponse.json({ error: `Too many requests. Please wait ${rateCheck.resetIn} seconds and try again.` }, { status: 429 });
    }

    await dbConnect();

    let body;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const { customer, product, customizations, additionalNotes, address } = body;

    // ── Validation ────────────────────────────────────────────────────
    if (!customer?.name || !customer?.email) {
      return NextResponse.json(
        { error: "Name and email are required." },
        { status: 400 }
      );
    }

    // Shipping address and customization details are required (the form checks the same).
    const addr = {};
    for (const [key, label, required, max] of ADDRESS_RULES) {
      const raw = address?.[key];
      if (raw != null && typeof raw !== "string") {
        return NextResponse.json({ error: `${label} is invalid.` }, { status: 400 });
      }
      const v = stripTags(raw || "").trim();
      if (required && !v) return NextResponse.json({ error: `${label} is required.` }, { status: 400 });
      if (v.length > max) return NextResponse.json({ error: `${label} is too long.` }, { status: 400 });
      addr[key] = v;
    }
    if (addr.street.length < 5) {
      return NextResponse.json({ error: "Please enter your full street address." }, { status: 400 });
    }

    if (typeof additionalNotes !== "string" || additionalNotes.trim().length < 10) {
      return NextResponse.json({ error: "Please describe the customization you want." }, { status: 400 });
    }
    if (additionalNotes.length > 2000) {
      return NextResponse.json({ error: "Customization details must be under 2000 characters." }, { status: 400 });
    }

    if (!product?.name) {
      return NextResponse.json(
        { error: "Product information is required." },
        { status: 400 }
      );
    }

    // ── Safe order number generation ──────────────────────────────────
    // The shared atomic counter, like checkout. Counting documents gave numbers that collided with the
    // counter's and were reused after a permanent delete (the order number is unique).
    const orderNumber = await getNextOrderNumber();

    // ── Generate unique idempotencyKey to avoid duplicate-index conflicts ─
    // The Order schema has a unique index on idempotencyKey.
    // If idempotencyKey is null, subsequent custom
    // orders throw E11000. A per-request UUID eliminates this completely.
    const idempotencyKey = `custom-${crypto.randomUUID()}`;


    // ── Safe productId handling ───────────────────────────────────────
    // product.id may be a valid ObjectId string or undefined — handle both
    let productId = undefined;
    if (product.id && mongoose.Types.ObjectId.isValid(product.id)) {
      productId = new mongoose.Types.ObjectId(product.id);
    }
    // Name, SKU and price come from the product itself when we can find it (the browser's copy is only a fallback).
    const productDoc = productId
      ? await Product.findById(productId).select("name sku slug price images image").lean()
      : null;
    const itemName = productDoc?.name || String(product.name).slice(0, 200);
    const itemPrice = Number(productDoc?.price ?? product.price) || 0;

    // Where the shopper is: their IP and its location (city, state, country, ISP, map pin), like a checkout order.
    const ipAddress = getClientIp(req);
    let ipLocation = null;
    try {
      ipLocation = await resolveIpLocation(ipAddress);
    } catch (e) {
      console.error("[CustomizationRequest] IP location lookup failed:", e.message);
    }

    // ── Build customization sub-document ─────────────────────────────
    const customizationData = {
      enabled: true,
      leatherColor:      customizations?.leatherColor      || "",
      leatherColorNote:  customizations?.leatherColorNote  || "",
      leatherType:       customizations?.leatherType       || "",
      leatherTypeNote:   customizations?.leatherTypeNote   || "",
      innerLining:       customizations?.innerLining       || "",
      innerLiningNote:   customizations?.innerLiningNote   || "",
      hardwareColor:     customizations?.hardwareColor     || "",
      hardwareColorNote: customizations?.hardwareColorNote || "",
      fur: {
        type:       customizations?.fur?.type      || "None",
        typeNote:   customizations?.fur?.typeNote  || "",
        color:      customizations?.fur?.color     || "",
        placement:  customizations?.fur?.placement || [],
        density:    customizations?.fur?.density   || "",
        removable:  customizations?.fur?.removable ?? null,
      },
      artwork: {
        leftChest:  customizations?.artwork?.leftChest  || null,
        rightChest: customizations?.artwork?.rightChest || null,
        leftArm:    customizations?.artwork?.leftArm    || null,
        rightArm:   customizations?.artwork?.rightArm   || null,
        back:       customizations?.artwork?.back       || null,
        other:      customizations?.artwork?.other      || null,
      },
    };

    // ── Create Order ──────────────────────────────────────────────────
    const newOrder = await Order.create({
      orderNumber,
      status: "Pending",
      items: [
        {
          ...(productId ? { productId } : {}),
          name:            itemName,
          sku:             productDoc?.sku || "",
          slug:            productDoc?.slug || product.slug || "",
          image:           productDoc?.images?.[0] || productDoc?.image || product.image || product.images?.[0] || "",
          priceAtPurchase: itemPrice,
          quantity:        1,
          customization:   customizationData,
        },
      ],
      financials: {
        subtotal:     itemPrice,
        shippingCost: 0,
        tax:          0,
        discountTotal: 0,
        total:        itemPrice,
        currency:     await getStoreCurrency(),
      },
      payment: {
        method: "Custom Inquiry",
        status: "Pending",
      },
      customer: {
        email:   customer.email,
        isGuest: true,
        ipAddress,
        ...(ipLocation ? { ipLocation } : {}),
      },
      shippingAddress: {
        fullName: customer.name,
        street:   addr.street,
        city:     addr.city,
        state:    addr.state,
        zip:      addr.zip,
        country:  addr.country,
        phone:    customer.phone || "",
      },
      customerNote: additionalNotes.trim(),
      idempotencyKey,
    });

    // ── Emails (errors are non-fatal) ─────────────────────────────────
    try {
      await sendCustomOrderConfirmation(newOrder);
    } catch (e) {
      console.error("[CustomizationRequest] Customer confirmation email failed:", e.message);
    }

    try {
      await sendAdminCustomOrderNotification(newOrder);
    } catch (e) {
      console.error("[CustomizationRequest] Admin notification email failed:", e.message);
    }

    return NextResponse.json(
      { success: true, orderNumber: newOrder.orderNumber },
      { status: 201 }
    );
  } catch (err) {
    console.error("[CustomizationRequest POST] Unhandled error:", err);
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
