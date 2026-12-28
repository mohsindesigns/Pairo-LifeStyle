import { describe, it, expect } from "vitest";
import { cleanMadeToMeasure } from "@/lib/madeToMeasureFields";

describe("cleanMadeToMeasure (what checkout saves for a Made to Measure line)", () => {
  it("keeps the known fields and our own uploaded artwork", () => {
    const out = cleanMadeToMeasure({
      enabled: true, unit: "cm", surcharge: 0, notes: "  Slim fit  ", measurementsLater: true,
      measurements: { chest: "100", weight: 80, hacked: "x" },
      artwork: { leftChest: { url: "/uploads/1798-logo.png", name: "logo.png" }, back: { url: "/uploads/2-back.pdf" } },
      extra: "dropped",
    }, 25);
    expect(out).toEqual({
      enabled: true, surcharge: 25, unit: "cm", notes: "Slim fit", measurementsLater: true,
      measurements: { chest: "100", weight: "80" },
      artwork: { leftChest: { url: "/uploads/1798-logo.png", name: "logo.png" }, rightChest: null, leftArm: null, rightArm: null, back: { url: "/uploads/2-back.pdf", name: "2-back.pdf" }, other: null },
    });
  });

  it("refuses artwork links that are not our own uploads", () => {
    for (const url of ["https://evil.example/x.png", "javascript:alert(1)", "/uploads/../.env", "//evil.example/uploads/x.png", "/api/x"]) {
      const out = cleanMadeToMeasure({ enabled: true, artwork: { leftChest: { url, name: "x" } } }, 25);
      expect(out.artwork, url).toBeUndefined();
    }
  });

  it("returns nothing for a line that is not Made to Measure", () => {
    expect(cleanMadeToMeasure(null, 25)).toBeNull();
    expect(cleanMadeToMeasure({ enabled: false }, 25)).toBeNull();
  });
});
