import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { adminPageName, adminTitle } from "@/lib/admin-title";

// Every admin page on disk, as a URL with sample values for its [params].
function adminRoutes(dir = path.join(process.cwd(), "src/app/admin"), base = "/admin") {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name === "page.js") out.push(base);
    if (entry.isDirectory() && !entry.name.startsWith("_")) {
      const seg = /^\[.+\]$/.test(entry.name) ? "abc123" : entry.name;
      out.push(...adminRoutes(path.join(dir, entry.name), `${base}/${seg}`));
    }
  }
  return out;
}

describe("admin tab titles", () => {
  it("names every admin page", () => {
    const unnamed = adminRoutes().filter((r) => !adminPageName(r));
    expect(unnamed).toEqual([]);
  });

  it("uses the specific page, not its parent", () => {
    expect(adminTitle("/admin")).toBe("Dashboard — Pairo Admin");
    expect(adminTitle("/admin/orders")).toBe("Orders — Pairo Admin");
    expect(adminPageName("/admin/orders/new")).toBe("Add New Order");
    expect(adminPageName("/admin/orders/refunds")).toBe("Refund Approvals");
    expect(adminPageName("/admin/orders/66f0c1")).toBe("Order");
    expect(adminPageName("/admin/products/66f0c1/edit")).toBe("Edit Product");
    expect(adminPageName("/admin/pages/66f0c1/builder")).toBe("Page Builder");
    expect(adminPageName("/admin/affiliates", "?view=payouts")).toBe("Payouts");
    expect(adminPageName("/admin/affiliates")).toBe("Affiliates");
    expect(adminPageName("/admin/settings/site", "?tab=footer")).toBe("Footer");
    expect(adminTitle("/admin/not-a-page")).toBe("Pairo Admin");
  });
});
