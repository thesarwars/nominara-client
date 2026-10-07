import { redirect } from "next/navigation";

export default function SignUp() {
  redirect("/onboarding/auth?mode=sign_up");
}
