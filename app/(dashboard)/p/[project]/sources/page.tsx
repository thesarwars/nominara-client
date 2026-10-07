import { Suspense } from "react";
import { SourcesSection } from "@/components/sources/SourcesSection";

export const metadata = { title: "Sources" };

export default function SourcesPage() {
  return (
    <Suspense>
      <SourcesSection />
    </Suspense>
  );
}
