import { Suspense } from "react";
import { PlanSection } from "@/components/plan/PlanSection";

export const metadata = { title: "Action Plan" };

export default function PlanPage() {
  return (
    <Suspense>
      <PlanSection />
    </Suspense>
  );
}
