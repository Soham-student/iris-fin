import { requireSession } from "@/lib/auth";
import { ActionForm } from "@/components/form";
import { AuthFrame } from "@/components/auth-frame";

/** Where invitation and reset links land: choose a password, then go to the app. */
export default async function SetPassword() {
  const s = await requireSession();
  return (
    <AuthFrame title="Create your password" sub={`Welcome, ${s.me.full_name}. Choose a password of at least 10 characters.`}>
      <ActionForm action="changePassword" hidden={{ home: "1" }} submit="Save password and continue">
        <label className="field"><span>New password</span><input className="input" name="password" type="password" autoComplete="new-password" minLength={10} required /></label>
        <label className="field"><span>Repeat password</span><input className="input" name="confirm" type="password" autoComplete="new-password" minLength={10} required /></label>
      </ActionForm>
    </AuthFrame>
  );
}
