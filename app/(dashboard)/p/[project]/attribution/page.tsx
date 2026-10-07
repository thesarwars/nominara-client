import { Suspense } from "react";
import { AttributionSection } from "@/components/attribution/AttributionSection";

export const metadata = { title: "Attribution" };

export default function AttributionPage() {
  return (
    <Suspense>
      <AttributionSection />
    </Suspense>
  );
}
