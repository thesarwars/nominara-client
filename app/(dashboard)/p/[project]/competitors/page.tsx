import { Suspense } from "react";
import { CompetitorsSection } from "@/components/competitors/CompetitorsSection";

export const metadata = { title: "Competitors" };

export default function CompetitorsPage() {
  return (
    <Suspense>
      <CompetitorsSection />
    </Suspense>
  );
}
