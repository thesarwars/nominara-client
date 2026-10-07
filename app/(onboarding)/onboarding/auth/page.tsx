import { Suspense } from "react";
import { AuthStep } from "@/components/onboarding/AuthStep";

export const metadata = { title: "Sign in" };

export default function AuthPage() {
  return (
    <Suspense>
      <AuthStep />
    </Suspense>
  );
}
