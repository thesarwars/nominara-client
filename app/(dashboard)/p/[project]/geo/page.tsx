import { Suspense } from "react";
import { GeoSection } from "@/components/geo/GeoSection";

export const metadata = { title: "GEO Insights" };

export default function GeoPage() {
  return (
    <Suspense>
      <GeoSection />
    </Suspense>
  );
}
