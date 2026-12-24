// Server only: the DHL undertaking settings and an order's letter (rules in ./undertaking.js, PDF in ./undertakingPdf.js).
import dbConnect from "@/lib/db";
import SiteConfig from "@/models/SiteConfig";
import { getDhlSettings, getProductCustoms } from "@/lib/dhl/client";
import { undertakingSettings, undertakingLines, applyLetterEdits } from "@/lib/undertaking";

/** The undertaking settings with every default filled in. */
export async function getUndertakingSettings() {
  await dbConnect();
  const config = await SiteConfig.findOne({ key: "main" }).select("commerce.dhl.undertaking").lean();
  return undertakingSettings(config?.commerce?.dhl?.undertaking);
}

/**
 * The order's lines still being shipped, each named as on the customs invoice, with its product's materials and the
 * wording changed for this order only (order.undertaking.edits) applied. Needs `items` and `undertaking` loaded.
 */
export async function orderUndertakingLines(order) {
  const dhl = await getDhlSettings();
  const lines = undertakingLines(order, await getProductCustoms(order), { hsCode: dhl.hsCode, manufacturerCountry: dhl.manufacturerCountry });
  return applyLetterEdits(lines, order?.undertaking?.edits);
}

/** A signatory by its place in the settings list ("" or out of range: none, a blank line to sign by hand). */
export function pickSignatory(settings, value) {
  const n = Number(value);
  return value !== "" && value != null && Number.isInteger(n) && n >= 0 && n < settings.signatories.length ? settings.signatories[n] : null;
}
