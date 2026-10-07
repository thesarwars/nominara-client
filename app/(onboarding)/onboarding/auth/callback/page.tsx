import { Suspense } from "react";
import { OauthCallback } from "@/components/onboarding/AuthStep";

export default function CallbackPage() {
  return (
    <Suspense>
      <OauthCallback />
    </Suspense>
  );
}
