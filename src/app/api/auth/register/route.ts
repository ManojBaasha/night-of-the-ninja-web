import { authReturnPath, registerSchema } from "@/lib/identity";
import { internalAddress } from "@/server/auth/accounts";
import { AuthResponseError, json, readWrite, respond } from "@/server/auth/http";
import { adminClient, signIn } from "@/server/auth/provider";
import { reserveAttempt } from "@/server/auth/rate-limit";

export const runtime = "nodejs";

export function POST(request: Request) {
  return respond(async () => {
    const input = await readWrite(request, registerSchema);
    const release = await reserveAttempt(request, "register", input.username.toLowerCase());
    const email = internalAddress(input.username);
    const { error } = await adminClient().auth.admin.createUser({
      email,
      password: input.password,
      email_confirm: true,
      app_metadata: { username: input.username, avatar_id: input.avatarId },
    });

    if (error) {
      if (error.code === "email_exists" || error.code === "user_already_exists") {
        throw new AuthResponseError(409, "USERNAME_UNAVAILABLE");
      }
      throw new AuthResponseError(503, "UNAVAILABLE");
    }

    await release();
    const loginError = await signIn(email, input.password);
    if (loginError) throw new AuthResponseError(503, "ACCOUNT_CREATED_SIGN_IN");
    return json({ redirectTo: authReturnPath(input.returnTo) ?? "/avatar" }, 201);
  });
}
