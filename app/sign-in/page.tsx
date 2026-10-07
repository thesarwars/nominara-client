import { redirect } from "next/navigation";

export default function SignIn() {
  redirect("/onboarding/auth?mode=sign_in");
}
