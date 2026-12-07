import "@/components/admin/marketing/ui/marketing.css";
import RequirePermission from "@/components/admin/RequirePermission";
import MarketingShell from "@/components/admin/marketing/ui/MarketingShell";

// Every /admin/marketing screen: staff session (middleware) + marketing.view (here), the sandbox /
// SMTP banner, shared settings context and the 20 s tick poller (see MarketingShell).
export default function MarketingLayout({ children }) {
  return (
    <RequirePermission permission="marketing.view">
      <MarketingShell>{children}</MarketingShell>
    </RequirePermission>
  );
}
