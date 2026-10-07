import { Suspense, type ReactNode } from "react";
import { ProjectChrome } from "@/components/project/ProjectChrome";

/** Project section bar + filter bar mount ONLY under /p/{project}/* (ui-ux §1). */
export default function ProjectLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense>
      <ProjectChrome>{children}</ProjectChrome>
    </Suspense>
  );
}
