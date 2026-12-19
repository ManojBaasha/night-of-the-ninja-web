import { AuthScreen } from "@/components/auth-screen";
import { authReturnPath } from "@/lib/identity";

export const metadata = { title: "Sign in" };

export default async function Login({ searchParams }: { searchParams: Promise<{ returnTo?: string | string[] }> }) {
  return <AuthScreen signup={false} returnTo={authReturnPath((await searchParams).returnTo)} />;
}
