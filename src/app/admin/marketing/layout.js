import "@/components/admin/marketing/ui/marketing.css";
import MarketingGate from "./MarketingGate";

// Every /admin/marketing screen: staff session (middleware) + marketing.view, the sandbox /
// SMTP banner, shared settings context and the 20 s tick poller (see MarketingShell).
// Refer a Friend (/admin/marketing/referrals) is the exception: it checks the Coupons
// permission itself (see MarketingGate).
export default function MarketingLayout({ children }) {
  return <MarketingGate>{children}</MarketingGate>;
}
