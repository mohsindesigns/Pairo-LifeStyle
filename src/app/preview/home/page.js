// LOCAL DESIGN PREVIEW of the new homepage ("store" direction). Not linked from anywhere; noindex.
// Everything shown comes from the store's own data: products, prices, categories, reviews, posts, menu, sale.
import StoreHome from "@/components/store/StoreHome";
import { loadPreviewData } from "./data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pairo · Homepage preview", robots: { index: false, follow: false } };

export default async function HomePreview() {
  const data = await loadPreviewData();
  return <StoreHome {...data} />;
}
