// The browser-tab title for an admin page: "Orders — Pairo Admin", "Edit Product — Pairo Admin".
// Admin pages are client components that share the layout's metadata, so the admin layout sets
// document.title from the URL with this table (src/app/admin/AdminLayoutClient.js). A test checks
// every admin page on disk has a name here (src/__tests__/admin-title.test.js).

export const ADMIN_TITLE_SUFFIX = "Pairo Admin";

const ID = "[^/]+";

// First match wins: specific routes before the general ones that would also match them.
const RULES = [
  ["/admin", "Dashboard"],

  ["/admin/orders/new", "Add New Order"],
  ["/admin/orders/refunds", "Refund Approvals"],
  ["/admin/orders/feedback-emails", "Feedback Emails"],
  [`/admin/orders/${ID}`, "Order"],
  ["/admin/orders", "Orders"],
  ["/admin/custom-jacket-orders", "Custom Orders"],
  ["/admin/abandoned-carts/settings", "Abandoned Cart Settings"],
  ["/admin/abandoned-carts/activity", "Abandoned Cart Activity"],
  [`/admin/abandoned-carts/emails/${ID}`, "Cart Reminder Email"],
  ["/admin/abandoned-carts/emails", "Cart Reminder Emails"],
  ["/admin/abandoned-carts", "Abandoned Carts"],
  ["/admin/size-confirmations", "Size Confirmations"],

  ["/admin/products/new", "Add New Product"],
  ["/admin/products/size-charts/new", "Add New Size Chart"],
  [`/admin/products/size-charts/${ID}`, "Edit Size Chart"],
  ["/admin/products/size-charts", "Size Charts"],
  ["/admin/products/categories/new", "Add New Category"],
  [`/admin/products/categories/(edit/)?${ID}(/edit)?`, "Edit Category"],
  [`/admin/products/(edit/)?${ID}(/edit)?`, "Edit Product"],
  [`/admin/product/${ID}`, "Edit Product"],
  ["/admin/products", "Products"],
  [`/admin/categories/(edit/)?${ID}(/edit)?`, "Edit Category"],
  [`/admin/category/${ID}`, "Edit Category"],
  ["/admin/categories", "Categories"],
  ["/admin/rack-3d", "3D Rack"],
  ["/admin/size-chart-items", "Size Chart Items"],
  ["/admin/reviews", "Reviews"],
  ["/admin/product-questions", "Questions"],
  ["/admin/product-process", "Product Process"],
  ["/admin/settings/filters", "Shop Filters"],

  ["/admin/customers/new", "Add New Customer"],
  [`/admin/customers/${ID}`, "Customer"],
  ["/admin/customers", "Customers"],
  ["/admin/custom-jacket-inquiries", "Custom Inquiries"],
  ["/admin/corporate-gifting-inquiries", "Gifting Inquiries"],
  ["/admin/contact", "Contact Forms"],

  ["/admin/analytics", "Store Analytics"],
  ["/admin/reports/sales", "Sales Report"],
  ["/admin/reports/sales-tax", "Sales Tax Thresholds"],
  [`/admin/site-analytics(/${ID})?`, "Visitor Analytics"],

  ["/admin/discounts", "Coupons"],
  ["/admin/promotions/new", "Add New Promotion"],
  [`/admin/promotions/${ID}`, "Edit Promotion"],
  ["/admin/promotions", "Promotions"],
  [`/admin/marketing/referrals/emails/${ID}`, "Refer a Friend Email Design"],
  ["/admin/marketing/referrals", "Refer a Friend"],
  ["/admin/marketing/campaigns/new", "New Campaign"],
  [`/admin/marketing/campaigns/${ID}/edit`, "Edit Campaign"],
  [`/admin/marketing/campaigns/${ID}`, "Campaign"],
  ["/admin/marketing/campaigns", "Campaigns"],
  [`/admin/marketing/automations/${ID}`, "Automation"],
  ["/admin/marketing/automations", "Automations"],
  ["/admin/marketing/contacts/import", "Import Contacts"],
  [`/admin/marketing/contacts/${ID}`, "Contact"],
  ["/admin/marketing/contacts", "Contacts"],
  ["/admin/marketing/lists", "Lists"],
  [`/admin/marketing/templates/${ID}`, "Edit Template"],
  ["/admin/marketing/templates", "Templates"],
  ["/admin/marketing/messages", "Email Log"],
  ["/admin/marketing/settings", "Email Marketing Settings"],
  ["/admin/marketing", "Email Marketing"],

  ["/admin/affiliates", "Affiliates"],

  ["/admin/settings/shipping/pickup-locations", "Pickup Locations"],
  ["/admin/settings/shipping/blocked-countries", "Blocked Countries"],
  ["/admin/settings/shipping/dhl", "DHL Express"],
  ["/admin/settings/shipping", "Shipping Zones"],
  ["/admin/settings/tax", "Tax"],

  ["/admin/blogs/new", "Add New Post"],
  ["/admin/blogs/categories/new", "Add New Post Category"],
  [`/admin/blogs/categories/(edit/)?${ID}(/edit)?`, "Edit Post Category"],
  ["/admin/blogs/categories", "Post Categories"],
  [`/admin/blogs/(edit/)?${ID}(/edit)?`, "Edit Post"],
  [`/admin/blog/${ID}`, "Edit Post"],
  ["/admin/blogs", "Posts"],
  ["/admin/media", "Media"],

  ["/admin/pages/new", "Add New Page"],
  [`/admin/pages/${ID}/builder`, "Page Builder"],
  [`/admin/pages/(edit/)?${ID}(/edit)?`, "Edit Page"],
  [`/admin/page/${ID}`, "Edit Page"],
  ["/admin/pages", "Pages"],
  ["/admin/gallery-items", "Gallery Items"],

  ["/admin/appearance", "Themes"],

  ["/admin/(settings/team|team|users)/new", "Add New User"],
  [`/admin/(settings/team|team|users)/${ID}`, "Edit User"],
  ["/admin/(settings/team|team|users)", "Users"],
  ["/admin/(settings/)?roles/new", "Add New Role"],
  ["/admin/(settings/)?roles", "Roles"],

  ["/admin/settings/logs", "Audit Log"],
  ["/admin/settings/scripts/new", "Add New Script"],
  [`/admin/settings/scripts/${ID}`, "Edit Script"],
  ["/admin/settings/scripts", "Custom Scripts"],
  ["/admin/trash", "Trash"],

  ["/admin/settings/site", "General Settings"],
  ["/admin/settings/emails", "Emails"],
  ["/admin/settings/notices", "Notices & Consent"],
].map(([pattern, label]) => [new RegExp(`^${pattern}/?$`), label]);

// /admin/affiliates?view=… is one page with tabs: the tab names the title.
const AFFILIATE_VIEWS = {
  overview: "Affiliates", list: "Affiliates", requests: "Affiliate Applications", links: "Referral Links",
  orders: "Affiliate Orders", conversions: "Conversions", commissions: "Commissions", payouts: "Payouts",
  analytics: "Affiliate Reports", settings: "Affiliate Settings",
};

// /admin/settings/site?tab=… likewise.
const SITE_TABS = {
  general: "General Settings", header: "Header", footer: "Footer", social: "Social Profiles",
  popup: "Popup", "floating-reviews": "Floating Reviews", redirects: "Redirects",
};

/** The page's name, or null for an admin URL the table does not know. */
export function adminPageName(pathname, search = "") {
  if (!pathname) return null;
  const query = new URLSearchParams(search);
  if (/^\/admin\/affiliates\/?$/.test(pathname)) {
    const view = query.get("view");
    if (view && AFFILIATE_VIEWS[view]) return AFFILIATE_VIEWS[view];
  }
  if (/^\/admin\/settings\/site\/?$/.test(pathname)) {
    const tab = query.get("tab");
    if (tab && SITE_TABS[tab]) return SITE_TABS[tab];
  }
  for (const [re, label] of RULES) if (re.test(pathname)) return label;
  return null;
}

/** "Orders — Pairo Admin"; just "Pairo Admin" when the page is unknown. */
export function adminTitle(pathname, search = "") {
  const name = adminPageName(pathname, search);
  return name ? `${name} — ${ADMIN_TITLE_SUFFIX}` : ADMIN_TITLE_SUFFIX;
}
