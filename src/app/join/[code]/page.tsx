import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { InviteEntry } from "@/components/room-entry";
import { inviteCodeSchema } from "@/lib/rooms";

export const metadata = { title: "Room invitation", robots: { index: false, follow: false } };

export default async function Join({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const parsed = inviteCodeSchema.safeParse(code);
  if (!parsed.success || code.length !== 6) notFound();
  if (parsed.data !== code) redirect(`/join/${parsed.data}`);
  return (
    <Shell>
      <section className="account-card">
        <h1>Room invitation</h1>
        <p>Join room <strong className="invite-code">{code}</strong> to take a seat.</p>
        <InviteEntry code={code} />
      </section>
    </Shell>
  );
}
