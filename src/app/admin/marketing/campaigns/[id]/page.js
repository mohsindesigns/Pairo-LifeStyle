import CampaignReport from "@/components/admin/marketing/campaigns/CampaignReport";

export const metadata = { title: "Campaign report | Marketing" };

export default async function CampaignReportPage({ params }) {
  const { id } = await params;
  return <CampaignReport id={id} />;
}
