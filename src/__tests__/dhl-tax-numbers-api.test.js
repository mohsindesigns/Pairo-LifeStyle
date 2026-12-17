import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import mongoose from "mongoose";
import dotenv from "dotenv";

// The shipper's tax numbers (VAT, EORI...) in Settings › Shipping › DHL Express: saved through the settings API and read
// back by the DHL client. The route writes the store's real SiteConfig ('main'), so this only runs against a scratch
// database (MONGODB_URI=mongodb://127.0.0.1:27017/pairo_dhl_check), which it drops afterwards.

dotenv.config({ path: ".env.local" });
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let session = null;
vi.mock("next-auth", () => ({ default: () => () => {}, getServerSession: () => Promise.resolve(session) }));

import SiteConfig from "@/models/SiteConfig";

const uri = process.env.MONGODB_URI || "";
const scratch = /pairo_[a-z_]*check/.test(uri);
const send = (body) => new Request("http://localhost/x", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe.skipIf(!scratch)("DHL tax numbers (scratch database only)", () => {
  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(uri);
    session = { user: { id: String(new mongoose.Types.ObjectId()), isStaff: true, role: { slug: "super-admin" } } };
  });
  afterAll(async () => {
    await mongoose.connection.db.dropDatabase();
  });

  it("saves rows with a number, skips empty rows, and the DHL client reads them back", async () => {
    const { PUT } = await import("@/app/api/admin/shipping/dhl/route");
    const res = await PUT(send({ shipper: { registrationNumbers: [
      { typeCode: "VAT", number: "1234567-8", issuerCountryCode: "PK" },
      { typeCode: "EOR", number: "", issuerCountryCode: "GB" },
      { typeCode: "EOR", number: "GB123456789000", issuerCountryCode: "gb" },
    ] } }));
    expect(res.status).toBe(200);
    const saved = (await SiteConfig.findOne({ key: "main" }).lean()).commerce.dhl.shipper.registrationNumbers;
    expect(saved).toEqual([
      { typeCode: "VAT", number: "1234567-8", issuerCountryCode: "PK" },
      { typeCode: "EOR", number: "GB123456789000", issuerCountryCode: "GB" },
    ]);
    const { getDhlSettings } = await import("@/lib/dhl/client");
    expect((await getDhlSettings()).shipper.registrationNumbers).toHaveLength(2);
  });

  it("refuses an unknown type, a bad number or a bad country, and keeps what was saved", async () => {
    const { PUT } = await import("@/app/api/admin/shipping/dhl/route");
    for (const row of [
      { typeCode: "XYZ", number: "12345678", issuerCountryCode: "PK" },
      { typeCode: "VAT", number: "12", issuerCountryCode: "PK" },
      { typeCode: "VAT", number: "12345678", issuerCountryCode: "ZZ" },
    ]) {
      expect((await PUT(send({ shipper: { registrationNumbers: [row] } }))).status).toBe(400);
    }
    expect((await SiteConfig.findOne({ key: "main" }).lean()).commerce.dhl.shipper.registrationNumbers).toHaveLength(2);
  });
});
