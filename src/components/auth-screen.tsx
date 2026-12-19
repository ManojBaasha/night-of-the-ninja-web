import { AuthForm } from "./auth-form";
import { Shell } from "./shell";

export function AuthScreen({ signup, returnTo }: { signup: boolean; returnTo?: string }) {
  return (
    <Shell>
      <section className="account-card">
        <h1>{signup ? "Create your account" : "Welcome back"}</h1>
        {returnTo?.startsWith("/join/") ? <p className="notice">Your invitation will carry over after you {signup ? "create an account" : "sign in"}.</p> : null}
        <AuthForm signup={signup} returnTo={returnTo} />
      </section>
    </Shell>
  );
}
