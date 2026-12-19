import { AuthScreen } from "@/components/auth-screen";
import { invitationPath } from "@/lib/identity";

export const metadata = { title: "Sign in" };

export default async function Login({ searchParams }: { searchParams: Promise<{ returnTo?: string | string[] }> }) {
  return <AuthScreen signup={false} returnTo={invitationPath((await searchParams).returnTo)} />;
}
