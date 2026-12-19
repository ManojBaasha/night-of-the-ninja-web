import { AvatarScreen } from "@/components/avatar-screen";
import { Shell } from "@/components/shell";

export const metadata = { title: "Your avatar" };

export default function Avatar() {
  return (
    <Shell>
      <section className="account-card">
        <h1>Your avatar</h1>
        <AvatarScreen />
      </section>
    </Shell>
  );
}
