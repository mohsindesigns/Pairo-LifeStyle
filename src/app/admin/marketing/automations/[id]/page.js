import FlowEditor from "@/components/admin/marketing/automations/FlowEditor";

export const metadata = { title: "Edit automation | Marketing" };

export default async function AutomationEditorPage({ params }) {
  const { id } = await params;
  return <FlowEditor id={id} />;
}
