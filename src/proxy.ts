import { NextResponse, type NextRequest } from "next/server";
import { invitationPath } from "@/lib/identity";

export function proxy(request: NextRequest) {
  const invite = invitationPath(request.nextUrl.pathname);
  if (!invite) return new NextResponse("Invitation link is invalid.", { status: 404 });

  // Milestone 1 preserves the invitation while the player establishes an account.
  const destination = request.nextUrl.clone();
  destination.pathname = "/avatar";
  destination.search = new URLSearchParams({ returnTo: invite }).toString();
  return NextResponse.rewrite(destination, { headers: { "Cache-Control": "private, no-store" } });
}

export const config = { matcher: "/join/:code" };
