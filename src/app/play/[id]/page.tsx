import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { PlayRoom } from "@/components/play-table";
import { roomIdSchema } from "@/lib/rooms";

export const runtime = "nodejs";
export const metadata = { title: "Table", robots: { index: false, follow: false } };

export default async function Play({ params }: { params: Promise<{ id: string }> }) {
  const id = roomIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  return <Shell><PlayRoom key={id.data} roomId={id.data} /></Shell>;
}
