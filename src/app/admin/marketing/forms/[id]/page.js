"use client";

import { useParams } from "next/navigation";
import FormEditor from "@/components/admin/marketing/forms/FormEditor";

// /admin/marketing/forms/[id]: edit one sign-up form (Content, Display rules, After sign-up, Sign-ups).
export default function EditSignupFormPage() {
  const { id } = useParams();
  return <FormEditor id={String(id)} />;
}
