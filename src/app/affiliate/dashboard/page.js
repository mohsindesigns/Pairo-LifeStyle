import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { redirect } from "next/navigation";
import dbConnect from "@/lib/db";
import AffiliateSettings from "@/models/AffiliateSettings";
import AffiliateDashboardClient from "@/components/affiliate/AffiliateDashboardClient";

export const metadata = {
  title: "Affiliate Portal — Pairo Studio",
  robots: "noindex, nofollow"
};

export default async function AffiliateDashboardPage() {
  const session = await getServerSession(authOptions);
  
  if (!session || !session.user?.isAffiliate) {
    redirect("/affiliate-login");
  }

  await dbConnect();
  // The payout minimum the payouts API enforces (AffiliateSettings.minimumPayoutAmount, 50 when unset).
  const settings = await AffiliateSettings.findOne().select("minimumPayoutAmount").lean().catch(() => null);
  const minPayout = settings?.minimumPayoutAmount || 50;

  return (
    <div className="bg-[#FAF9F6] min-h-screen text-black">
      <AffiliateDashboardClient userSession={session} minPayout={minPayout} />
    </div>
  );
}
