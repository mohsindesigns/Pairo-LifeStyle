import { describe, it, expect, afterAll } from "vitest";
import dotenv from "dotenv";
import zlib from "zlib";
import mongoose from "mongoose";

dotenv.config({ path: ".env.local" });

import {
  resolveReportRange, normalizeCountry, normalizeState, normalizeCity, targetForPeriod, summarizeSales, cleanSalesTarget, orderType,
} from "@/lib/salesReport";
import { buildXlsx, safeCellText } from "@/lib/xlsxWriter";
import { salesReportXlsx } from "@/lib/salesReportXlsx";
import { buildSalesReportPdf } from "@/lib/salesReportPdf";
import { periodText } from "@/lib/salesReportText";

// Reads the named file out of a zip made by zipFiles (local headers, deflate).
function unzipEntry(buf, name) {
  let o = 0;
  while (buf.readUInt32LE(o) === 0x04034b50) {
    const size = buf.readUInt32LE(o + 18);
    const nlen = buf.readUInt16LE(o + 26);
    const elen = buf.readUInt16LE(o + 28);
    const entry = buf.slice(o + 30, o + 30 + nlen).toString("utf8");
    const data = buf.slice(o + 30 + nlen + elen, o + 30 + nlen + elen + size);
    if (entry === name) return zlib.inflateRawSync(data).toString("utf8");
    o += 30 + nlen + elen + size;
  }
  return null;
}

const NOW = new Date("2026-12-28T15:00:00Z");
const TZ = "America/New_York";

describe("report periods", () => {
  it("resolves last month, this year and a custom range in the time zone", () => {
    const lm = resolveReportRange({ range: "lastMonth", now: NOW, timeZone: TZ });
    expect([lm.first, lm.last, lm.days]).toEqual(["2026-11-01", "2026-11-30", 30]);
    const y = resolveReportRange({ range: "year", now: NOW, timeZone: TZ });
    expect([y.first, y.last, y.chartBy]).toEqual(["2026-01-01", "2026-12-28", "month"]);
    const c = resolveReportRange({ range: "custom", from: "2026-12-31", to: "2026-12-01", now: NOW, timeZone: TZ });
    expect([c.first, c.last]).toEqual(["2026-12-01", "2026-12-28"]); // swapped and capped at today
    expect(resolveReportRange({ range: "bogus", now: NOW, timeZone: TZ }).key).toBe("30d");
    expect(periodText(lm)).toBe("Nov 1 - 30, 2026");
  });
});

describe("places", () => {
  it("merges codes, names and spellings of the same country, state and city", () => {
    expect(normalizeCountry("US")).toEqual({ code: "US", name: "United States" });
    expect(normalizeCountry("usa").code).toBe("US");
    expect(normalizeCountry("United States of America").code).toBe("US");
    expect(normalizeCountry("united kingdom").code).toBe("GB");
    expect(normalizeCountry("pk").name).toBe("Pakistan");
    expect(normalizeState("tx", "US")).toBe("Texas");
    expect(normalizeState("ON", "CA")).toBe("Ontario");
    expect(normalizeState("punjab", "PK")).toBe("Punjab");
    expect(normalizeCity("NEW YORK")).toBe("New York");
    expect(normalizeCity("McAllen")).toBe("McAllen");
  });
});

describe("sales target", () => {
  it("prorates part months by days", () => {
    expect(targetForPeriod(3100, "2026-12-01", "2026-12-31")).toBe(3100);
    expect(targetForPeriod(3100, "2026-12-01", "2026-12-15")).toBe(1500);
    expect(targetForPeriod(3000, "2026-11-16", "2026-12-31")).toBe(4500); // half of Nov + all of Dec
    expect(targetForPeriod(0, "2026-12-01", "2026-12-31")).toBe(0);
  });
  it("only accepts amounts from 0 up to the limit", () => {
    expect(cleanSalesTarget("10,000")).toBe(10000);
    expect(cleanSalesTarget("")).toBe(0);
    expect(cleanSalesTarget(-5)).toBeNull();
    expect(cleanSalesTarget("abc")).toBeNull();
    expect(cleanSalesTarget(1e12)).toBeNull();
  });
});

const order = (n, over = {}) => ({
  _id: `o${n}`, orderNumber: `T-${n}`, createdAt: new Date("2026-12-10T16:00:00Z"), status: "Delivered",
  payment: { method: "Card", status: "Paid", refundedAmount: 0 },
  financials: { total: 100, subtotal: 90, shippingCost: 10, tax: 0, discountTotal: 0 },
  customer: { email: `buyer${n}@example.invalid` },
  shippingAddress: { fullName: `Buyer ${n}`, country: "US", state: "TX", city: "Austin" },
  items: [{ productId: "p1", name: "Red Coat", sku: "RC-1", priceAtPurchase: 90, quantity: 1 }],
  ...over,
});

describe("summarizeSales", () => {
  const range = resolveReportRange({ range: "month", now: NOW, timeZone: TZ });
  const orders = [
    order(1),
    order(2, { shippingAddress: { fullName: "B2", country: "United States", state: "Texas", city: "austin" } }),
    order(3, {
      payment: { method: "Cash on Delivery", status: "Partially Refunded", refundedAmount: 40 },
      shippingAddress: { fullName: "B3", country: "GB", state: "", city: "London" },
      items: [{ productId: "p2", name: "Black Jacket", priceAtPurchase: 50, quantity: 3, refundedQuantity: 1, madeToMeasure: { enabled: true } }],
    }),
    order(4, { shippingAddress: {}, customer: { email: "buyer1@example.invalid", ipLocation: { countryCode: "PK", state: "Punjab", city: "Lahore" } } }),
  ];
  const r = summarizeSales({
    orders, prevOrders: [order(9)], range, returningBuyers: new Set(["buyer2@example.invalid"]),
    categoriesByProduct: new Map([["p1", ["Coats"]]]), monthlyTarget: 1000, thisMonthNet: 360, withCustomers: true,
  });

  it("adds up the totals", () => {
    expect(r.totals.orders).toBe(4);
    expect(r.totals.net).toBe(360); // 4 × 100 less 40 refunded
    expect(r.totals.refunds).toBe(40);
    expect(r.totals.items).toBe(5); // 1 + 1 + (3 − 1 refunded) + 1
    expect(r.totals.aov).toBe(90);
    expect(r.previous.net).toBe(100);
    expect(r.totals.customers).toBe(3); // buyer1 bought twice
    expect(r.totals.returningCustomers).toBe(1);
  });

  it("groups by country, state and city, merging spellings, with IP location as fallback", () => {
    expect(r.countries.map((c) => [c.country, c.orders, c.net])).toEqual([["United States", 2, 200], ["Pakistan", 1, 100], ["United Kingdom", 1, 60]]);
    expect(r.states[0]).toMatchObject({ state: "Texas", country: "United States", orders: 2 });
    expect(r.cities.find((c) => c.city === "Austin").orders).toBe(2);
    expect(r.cities.find((c) => c.city === "Lahore")).toMatchObject({ state: "Punjab", country: "Pakistan" });
    expect(r.states.find((s) => s.country === "United Kingdom").state).toBe("Not given");
    expect(r.countries.reduce((n, c) => n + c.share, 0)).toBeCloseTo(1);
  });

  it("ranks products by units sold and fills categories", () => {
    expect(r.products.map((p) => [p.name, p.units, p.sales, p.orders])).toEqual([["Red Coat", 3, 270, 3], ["Black Jacket", 2, 100, 1]]);
    expect(r.categories.map((c) => c.category)).toEqual(["Coats", "Uncategorized"]);
    expect(r.orderTypes.find((t) => t.type === "Made to Measure").orders).toBe(1);
    expect(orderType({ payment: { method: "Custom Inquiry" }, items: [] })).toBe("Custom inquiry");
  });

  it("works out the target for the month and the period", () => {
    expect(r.target.thisMonth.achieved).toBeCloseTo(0.36);
    expect(r.target.thisMonth.remaining).toBe(640);
    expect(r.target.thisMonth.daysLeft).toBe(4); // Dec 28 – 31
    expect(r.target.thisMonth.perDayNeeded).toBe(160);
    expect(r.target.period).toBeCloseTo((1000 * 28) / 31, 1);
    expect(r.months).toHaveLength(1);
    expect(r.series).toHaveLength(28);
    expect(r.series.find((d) => d.key === "2026-12-10").orders).toBe(4);
  });

  it("leaves top customers out unless asked", () => {
    expect(r.customers[0].email).toBe("buyer1@example.invalid");
    expect(summarizeSales({ orders, range }).customers).toBeNull();
  });

  it("builds an Excel file with every sheet, and a PDF", async () => {
    const report = { ...r, generatedAt: NOW.toISOString() };
    const xlsx = salesReportXlsx(report);
    expect(xlsx.slice(0, 2).toString()).toBe("PK");
    const wb = unzipEntry(xlsx, "xl/workbook.xml");
    for (const name of ["Summary", "Monthly vs target", "By day", "Countries", "States", "Cities", "Products", "Categories", "Top customers"]) {
      expect(wb).toContain(`name="${name}"`);
    }
    const cities = unzipEntry(xlsx, "xl/worksheets/sheet6.xml");
    expect(cities).toContain("Lahore");
    const pdf = await buildSalesReportPdf(report);
    expect(pdf.slice(0, 4).toString()).toBe("%PDF");
  });
});

describe("xlsx writer", () => {
  it("never writes text a spreadsheet could run as a formula", () => {
    expect(safeCellText("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(safeCellText("@SUM")).toBe("'@SUM");
    expect(safeCellText("Austin")).toBe("Austin");
    const xml = unzipEntry(buildXlsx([{ name: "A/B", columns: [{ header: "x" }], rows: [["=1+1"], ["<b>&"]] }]), "xl/worksheets/sheet1.xml");
    expect(xml).toContain("'=1+1");
    expect(xml).toContain("&lt;b&gt;&amp;");
    expect(xml).not.toContain("<f>");
  });
});

afterAll(async () => {
  if (mongoose.connection.readyState) await mongoose.disconnect();
});
