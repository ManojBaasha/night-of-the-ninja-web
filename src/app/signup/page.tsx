import { AuthScreen } from "@/components/auth-screen";
import { authReturnPath } from "@/lib/identity";

export const metadata = { title: "Create account" };

export default async function Signup({ searchParams }: { searchParams: Promise<{ returnTo?: string | string[] }> }) {
  return <AuthScreen signup returnTo={authReturnPath((await searchParams).returnTo)} />;
}
