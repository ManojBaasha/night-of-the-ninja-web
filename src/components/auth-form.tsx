"use client";

import { useState, type FormEvent } from "react";
import { authPath, invitationPath, loginSchema, registerSchema } from "@/lib/identity";
import { notifySessionChange } from "@/lib/session-events";
import { AvatarPicker } from "./avatars";

const errors: Record<string, string> = {
  INVALID_CREDENTIALS: "That username or password didn’t work.",
  USERNAME_UNAVAILABLE: "That username is taken.",
  THROTTLED: "Too many attempts. Wait a few minutes and try again.",
  ACCOUNT_CREATED_SIGN_IN: "Your account was created. Sign in to continue.",
};

export function AuthForm({ signup, returnTo }: { signup: boolean; returnTo?: string }) {
  const [avatarId, setAvatarId] = useState(1);
  const [shown, setShown] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const credentials = { username: form.get("username"), password: form.get("password"), returnTo };
    const parsed = signup
      ? registerSchema.safeParse({ ...credentials, confirmation: form.get("confirmation"), avatarId })
      : loginSchema.safeParse(credentials);

    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }

    setPending(true);
    setError("");
    try {
      const response = await fetch(signup ? "/api/auth/register" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(Object.hasOwn(errors, result.code) ? errors[result.code] : "Account service is unavailable. Try again.");
        return;
      }

      notifySessionChange();
      window.location.replace(invitationPath(result.redirectTo) ?? "/avatar");
    } catch {
      setError("The connection was interrupted. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="account-form" method="post" onSubmit={submit}>
      <label className="field">
        Username
        <input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false}
          aria-describedby={signup ? "username-hint" : undefined} required />
      </label>
      {signup ? <p className="field-hint" id="username-hint">3–20 letters, numbers, or underscores.</p> : null}
      <div className="password-group">
        <label className="field" htmlFor="password">Password</label>
        <div className="password-field">
          <input id="password" name="password" type={shown ? "text" : "password"}
            aria-describedby={signup ? "password-hint" : undefined}
            autoComplete={signup ? "new-password" : "current-password"} required />
          <button type="button" className="reveal" onClick={() => setShown(!shown)}>
            {shown ? "Hide" : "Show"}<span className="sr-only"> password</span>
          </button>
        </div>
      </div>
      {signup ? (
        <>
          <p className="field-hint" id="password-hint">At least 12 characters and no more than 72 UTF-8 bytes.</p>
          <label className="field">
            Confirm password
            <input name="confirmation" type={shown ? "text" : "password"} autoComplete="new-password" required />
          </label>
          <AvatarPicker value={avatarId} onChange={setAvatarId} disabled={pending} />
        </>
      ) : null}
      {error ? <p className="notice error" role="alert">{error}</p> : null}
      <button className="button primary" disabled={pending}>
        {pending ? (signup ? "Creating account…" : "Signing in…") : signup ? "Create account" : "Sign in"}
      </button>
      <p className="field-hint">There is no self-service password reset.</p>
      <p className="account-alternate">
        {signup ? "Already have an account?" : "New here?"}{" "}
        <a href={authPath(signup ? "/login" : "/signup", returnTo)}>{signup ? "Sign in" : "Create an account"}</a>
      </p>
    </form>
  );
}
