import Link from "next/link";
import { AuthFrame } from "@/components/auth-frame";
import { ForgotForm } from "./form";

export default function ForgotPassword() {
  return (
    <AuthFrame title="Reset your password" sub="Enter your email and we will send you a link to choose a new one.">
      <ForgotForm />
      <Link href="/login" className="link mt-4 inline-block text-[12.5px]">Back to sign in</Link>
    </AuthFrame>
  );
}
