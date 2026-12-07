import ContactProfile from "@/components/admin/marketing/audience/ContactProfile";

export default async function MarketingContactPage({ params }) {
  const { id } = await params;
  return <ContactProfile id={id} />;
}
