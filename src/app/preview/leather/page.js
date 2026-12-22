// LOCAL DESIGN PREVIEW: second homepage concept ("Leather"). Not linked from anywhere; noindex.
// Uses the same store data as /preview/home.
import LeatherHome from "@/components/store/LeatherHome";
import { loadPreviewData } from "../home/data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pairo · Homepage preview (Leather)", robots: { index: false, follow: false } };

export default async function LeatherPreview() {
  const data = await loadPreviewData();
  return <LeatherHome {...data} />;
}
