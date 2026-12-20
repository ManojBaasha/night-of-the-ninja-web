import { ProfileScreen } from "@/components/profile-screen";
import { Shell } from "@/components/shell";

export const metadata = { title: "Your profile" };

export default function Avatar() {
  return (
    <Shell>
      <section className="account-card">
        <h1>Your profile</h1>
        <ProfileScreen />
      </section>
    </Shell>
  );
}
