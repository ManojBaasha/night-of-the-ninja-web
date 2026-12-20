import { LeaderboardScreen } from "@/components/leaderboard-screen";
import { Shell } from "@/components/shell";

export const metadata = { title: "Leaderboard" };

export default function Leaderboard() {
  return (
    <Shell>
      <section className="account-card">
        <h1>Leaderboard</h1>
        <p className="lede">Wins, then win rate, then games played.</p>
        <LeaderboardScreen />
      </section>
    </Shell>
  );
}
