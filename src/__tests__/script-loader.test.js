import { describe, it, expect, vi, beforeEach } from "vitest";

// ScriptLoader without a database: the DB, the request headers and the client loader are stubbed, so these tests pin
// what the server injects (template tags, pasted snippets, verification metas) and when it injects nothing.

const state = vi.hoisted(() => ({
  config: null,
  scripts: [],
  headers: {},
  dbDown: false,
  siteConfigSelect: null,
}));

vi.mock("next/headers", () => ({
  headers: async () => ({ get: (key) => state.headers[key] ?? null }),
}));
vi.mock("@/lib/db", () => ({
  default: async () => {
    if (state.dbDown) throw new Error("db down");
  },
}));
vi.mock("@/models/SiteConfig", () => ({
  default: {
    findOne: () => {
      const query = {
        select: (fields) => { state.siteConfigSelect = fields; return query; },
        lean: async () => state.config,
      };
      return query;
    },
  },
}));
vi.mock("@/models/Script", () => ({
  default: {
    find: () => {
      const query = { select: () => query, sort: () => query, lean: async () => state.scripts };
      return query;
    },
  },
}));
vi.mock("@/components/common/ClientScriptLoader", () => ({
  default: function ClientScriptLoader() { return null; },
}));

const { default: ScriptLoader } = await import("@/components/common/ScriptLoader");

// Every element in the returned tree, depth first.
function elements(node, out = []) {
  if (Array.isArray(node)) { node.forEach((n) => elements(n, out)); return out; }
  if (!node || typeof node !== "object") return out;
  out.push(node);
  elements(node.props?.children, out);
  return out;
}

const script = (over) => ({
  _id: Math.random().toString(16).slice(2),
  type: "custom",
  location: "head",
  targeting: { type: "all", routes: [] },
  templateConfig: {},
  loadStrategy: "afterInteractive",
  ...over,
});

beforeEach(() => {
  state.config = { features: {} };
  state.scripts = [];
  state.headers = { "x-pathname": "/" };
  state.dbDown = false;
  state.siteConfigSelect = null;
});

describe("ScriptLoader", () => {
  it("renders a pasted snippet as real tags: meta, async external script with data attributes, inline script, noscript", async () => {
    state.scripts = [
      script({
        code:
          '<meta name="p:domain_verify" content="abc123"/>' +
          '<script async src="https://t.leadrixo.com/leados.js" data-site-key="sk_1" data-collector="https://t.leadrixo.com"></script>' +
          "<script>window.__x = 1;</script>" +
          '<noscript><img src="https://ct.pinterest.com/v3/?noscript=1" /></noscript>',
      }),
    ];
    const tree = elements(await ScriptLoader({ location: "head" }));
    const meta = tree.find((e) => e.type === "meta");
    expect(meta.props).toMatchObject({ name: "p:domain_verify", content: "abc123" });
    const external = tree.find((e) => e.type === "script" && e.props.src);
    expect(external.props).toMatchObject({
      src: "https://t.leadrixo.com/leados.js",
      async: true,
      "data-site-key": "sk_1",
      "data-collector": "https://t.leadrixo.com",
    });
    const inline = tree.find((e) => e.type === "script" && !e.props.src);
    expect(inline.props.dangerouslySetInnerHTML.__html).toBe("window.__x = 1;");
    expect(tree.some((e) => e.type === "noscript")).toBe(true);
  });

  it("renders template scripts and verification metas, once per template id", async () => {
    state.scripts = [
      script({ type: "ga4", templateConfig: { trackingId: "G-TEST123" } }),
      script({ type: "ga4", templateConfig: { trackingId: "G-TEST123" } }), // same id twice: injected once
      script({ type: "verification", templateConfig: { verificationId: "tp-1", verificationProvider: "pinterest" } }),
    ];
    const tree = elements(await ScriptLoader({ location: "head" }));
    const gtagSrcs = tree.filter((e) => String(e.props?.src || "").includes("gtag/js?id=G-TEST123"));
    expect(gtagSrcs).toHaveLength(1);
    expect(tree.find((e) => e.type === "meta").props).toMatchObject({ name: "p:domain_verify", content: "tp-1" });
  });

  it("only injects the scripts for the slot being rendered", async () => {
    state.scripts = [
      script({ location: "head", code: "<script>head()</script>" }),
      script({ location: "body_top", code: "<script>bodyTop()</script>" }),
    ];
    const head = elements(await ScriptLoader({ location: "head" })).filter((e) => e.type === "script");
    expect(head.map((e) => e.props.dangerouslySetInnerHTML.__html)).toEqual(["head()"]);
  });

  it("reads only the kill switch from SiteConfig", async () => {
    await ScriptLoader({ location: "head" });
    expect(state.siteConfigSelect).toBe("features.disableAllScripts");
  });

  it("injects nothing when the emergency kill switch is on", async () => {
    state.config = { features: { disableAllScripts: true } };
    state.scripts = [script({ code: "<script>x()</script>" })];
    expect(await ScriptLoader({ location: "head" })).toBeNull();
  });

  it("injects nothing on admin pages", async () => {
    state.headers = { "x-pathname": "/admin/orders" };
    state.scripts = [script({ code: "<script>x()</script>" })];
    expect(await ScriptLoader({ location: "head" })).toBeNull();
  });

  it("renders nothing (instead of breaking the page) when the database is down or an entry is malformed", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    state.dbDown = true;
    expect(await ScriptLoader({ location: "head" })).toBeNull();

    state.dbDown = false;
    state.scripts = [script({ type: "ga4", templateConfig: undefined })];
    expect(await ScriptLoader({ location: "head" })).toBeNull();
    expect(errors).toHaveBeenCalledTimes(2);
    errors.mockRestore();
  });
});
