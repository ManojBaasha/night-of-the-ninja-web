import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { RoomLobby } from "@/components/room-lobby";
import { roomIdSchema } from "@/lib/rooms";

export const metadata = { title: "Lanterns & Moths", robots: { index: false, follow: false } };

// The static shell carries no game data; the client loads the viewer's projection.
export default async function Play({ params }: { params: Promise<{ id: string }> }) {
  const id = roomIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  return <Shell><RoomLobby key={id.data} roomId={id.data} /></Shell>;
}
