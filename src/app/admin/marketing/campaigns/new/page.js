import { Suspense } from "react";
import CampaignWizard from "@/components/admin/marketing/campaigns/CampaignWizard";

export const metadata = { title: "New campaign | Marketing" };

// Creates a draft straight away (defaults from Marketing settings) and continues as its editor.
export default function NewCampaignPage() {
  return (
    <Suspense fallback={null}>
      <CampaignWizard />
    </Suspense>
  );
}
