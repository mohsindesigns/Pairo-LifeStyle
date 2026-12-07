import { Suspense } from "react";
import CampaignWizard from "@/components/admin/marketing/campaigns/CampaignWizard";

export const metadata = { title: "Edit campaign | Marketing" };

export default async function EditCampaignPage({ params }) {
  const { id } = await params;
  return (
    <Suspense fallback={null}>
      <CampaignWizard id={id} />
    </Suspense>
  );
}
