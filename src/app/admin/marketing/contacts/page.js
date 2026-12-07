import { Suspense } from "react";
import ContactsBrowser from "@/components/admin/marketing/audience/ContactsBrowser";

// /admin/marketing/contacts?category=&status=&q=&tag=&list=&segment=&sort=&page=
// The URL holds every filter, so links from the overview (e.g. ?category=contact_form) open the right view.
export default function MarketingContactsPage() {
  return (
    <Suspense fallback={null}>
      <ContactsBrowser />
    </Suspense>
  );
}
