import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { RoomLobby } from "@/components/room-lobby";
import { roomIdSchema } from "@/lib/rooms";

export const metadata = { title: "Private room", robots: { index: false, follow: false } };

export default async function Room({ params }: { params: Promise<{ id: string }> }) {
  const id = roomIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  return <Shell><RoomLobby key={id.data} roomId={id.data} /></Shell>;
}
