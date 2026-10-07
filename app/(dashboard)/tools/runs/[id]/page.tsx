import { RunView } from "@/components/tools/RunView";

export const metadata = { title: "Tool run" };

export default async function ToolRunPage({ params }: { params: Promise<{ id: string }> }) {
  return <RunView id={(await params).id} />;
}
