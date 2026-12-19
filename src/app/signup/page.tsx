import { AuthScreen } from "@/components/auth-screen";
import { invitationPath } from "@/lib/identity";

export const metadata = { title: "Create account" };

export default async function Signup({ searchParams }: { searchParams: Promise<{ returnTo?: string | string[] }> }) {
  return <AuthScreen signup returnTo={invitationPath((await searchParams).returnTo)} />;
}
