import { AvatarScreen } from "@/components/avatar-screen";
import { Shell } from "@/components/shell";
import { invitationPath } from "@/lib/identity";

export const metadata = { title: "Your avatar" };

export default async function Avatar({ searchParams }: { searchParams: Promise<{ returnTo?: string | string[] }> }) {
  return (
    <Shell>
      <section className="account-card">
        <h1>Your avatar</h1>
        <AvatarScreen returnTo={invitationPath((await searchParams).returnTo)} />
      </section>
    </Shell>
  );
}
