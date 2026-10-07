import { Suspense } from "react";
import { AuxSection } from "@/components/aux/AuxSection";

export const metadata = { title: "AUX Health" };

export default function AuxPage() {
  return (
    <Suspense>
      <AuxSection />
    </Suspense>
  );
}
