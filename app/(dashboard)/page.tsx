import { Suspense } from "react";
import { CommandCenter } from "@/components/command-center/CommandCenter";

export const metadata = { title: "Command Center" };

export default function CommandCenterPage() {
  return (
    <Suspense>
      <CommandCenter />
    </Suspense>
  );
}
