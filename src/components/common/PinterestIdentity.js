"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { setStoreBrand } from "@/lib/analytics";
import { applyPinterestConsent, rememberShopper, schedulePageVisit } from "@/lib/pinterestTag";

const SYNC_KEY = "pairo_match_sync";

/** Keeps Pinterest up to date: the cookie banner's choice, every page visited, and once per visit who is signed in. */
export default function PinterestIdentity({ brand }) {
  useState(() => setStoreBrand(brand)); // before any page below reports a product
  const { data: session, status } = useSession();
  const pathname = usePathname() || "";
  const isAdminArea = pathname.startsWith("/admin");
  const customerId = session?.user?.id && !session.user.isStaff && !session.user.isAffiliate ? session.user.id : "";

  useEffect(() => {
    if (isAdminArea) return;
    applyPinterestConsent();
    window.addEventListener("pairo-cookie-consent", applyPinterestConsent);
    return () => window.removeEventListener("pairo-cookie-consent", applyPinterestConsent);
  }, [isAdminArea]);

  useEffect(() => {
    if (!isAdminArea && !pathname.startsWith("/affiliate")) schedulePageVisit();
  }, [isAdminArea, pathname]);

  useEffect(() => {
    if (isAdminArea || status === "loading") return;
    const visitor = customerId || "guest";
    try {
      if (sessionStorage.getItem(SYNC_KEY) === visitor) return;
      sessionStorage.setItem(SYNC_KEY, visitor);
    } catch {}
    rememberShopper();
  }, [isAdminArea, status, customerId]);

  return null;
}
