import { Suspense } from "react";
import { PromptsSection } from "@/components/prompts/PromptsSection";

export const metadata = { title: "Prompts" };

export default function PromptsPage() {
  return (
    <Suspense>
      <PromptsSection />
    </Suspense>
  );
}
