import { Suspense } from "react";
import CampaignList from "@/components/admin/marketing/campaigns/CampaignList";

export const metadata = { title: "Campaigns — Pairo Admin" };

// /admin/marketing/campaigns?status=&q=&page=  (the URL keeps the tab, search and page)
export default function CampaignsPage() {
  return (
    <Suspense fallback={null}>
      <CampaignList />
    </Suspense>
  );
}
