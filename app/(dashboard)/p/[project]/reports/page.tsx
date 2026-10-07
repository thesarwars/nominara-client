import { Suspense } from "react";
import { ReportsSection } from "@/components/reports/ReportsSection";

export const metadata = { title: "Reports" };

export default function ReportsPage() {
  return (
    <Suspense>
      <ReportsSection />
    </Suspense>
  );
}
