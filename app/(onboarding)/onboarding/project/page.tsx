import { Suspense } from "react";
import { ProjectStep } from "@/components/onboarding/ProjectStep";

export const metadata = { title: "Project" };

export default function ProjectPage() {
  // The command bar opens this screen with the project name in the query string (ProjectStep reads it), which needs a Suspense boundary.
  return (
    <Suspense>
      <ProjectStep />
    </Suspense>
  );
}
