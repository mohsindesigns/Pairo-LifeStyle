"use client";

import { usePathname } from "next/navigation";
import RequirePermission from "@/components/admin/RequirePermission";
import MarketingShell from "@/components/admin/marketing/ui/MarketingShell";

// Refer a Friend (/admin/marketing/referrals) sits in the sidebar's Marketing menu next to Coupons and
// uses the Coupons permission (promotions.*), not the email-marketing one: it checks its own permission
// and skips the email-marketing shell (settings load + tick poller) it doesn't use.
const OWN_GATE = ["/admin/marketing/referrals"];

export default function MarketingGate({ children }) {
  const pathname = usePathname() || "";
  if (OWN_GATE.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return children;
  return (
    <RequirePermission permission="marketing.view">
      <MarketingShell>{children}</MarketingShell>
    </RequirePermission>
  );
}
