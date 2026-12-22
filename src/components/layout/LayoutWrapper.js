"use client";

import { usePathname } from "next/navigation";
import Navbar from "@/components/layout/Navbar";
import SaleCountdownBar from "@/components/layout/SaleCountdownBar";
import Footer from "@/components/layout/Footer";
import CartDrawer from "@/components/layout/CartDrawer";
import ReferralDiscountPopup from "@/components/common/ReferralDiscountPopup";
import SignupFormsHost from "@/components/signup-forms/SignupFormsHost";
import FloatingReviews from "@/components/layout/FloatingReviews";

export default function LayoutWrapper({ children }) {
  const pathname = usePathname();
  const isIsolatedRoute = pathname?.startsWith("/admin") || pathname?.startsWith("/admin-login") || pathname?.startsWith("/affiliate") || pathname?.startsWith("/profile");

  // Local design previews (src/app/preview) bring their own header and footer; only the cart drawer is shared.
  if (pathname?.startsWith("/preview")) {
    return (
      <div className="relative w-full min-h-screen">
        <CartDrawer />
        <main>{children}</main>
      </div>
    );
  }

  if (isIsolatedRoute) {
    return (
      <div className="relative w-full overflow-x-clip min-h-screen flex flex-col">
        <main className="flex-1 flex flex-col">{children}</main>
      </div>
    );
  }

  return (
    <div className="relative w-full overflow-x-clip min-h-screen flex flex-col">
      {/* First: a sign-up top bar sits in the page flow above the header (popups and slide-ins are fixed). */}
      <SignupFormsHost />
      <SaleCountdownBar />
      <Navbar />
      <ReferralDiscountPopup />
      <CartDrawer />
      <FloatingReviews />
      <main className="flex-1 flex flex-col">{children}</main>
      <Footer />
    </div>
  );
}


