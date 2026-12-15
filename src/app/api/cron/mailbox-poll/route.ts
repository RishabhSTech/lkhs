import { NextResponse } from "next/server";
import { pollMailboxIfDue } from "@/lib/mailbox/sync";

// A catch-up after a long outage parses many emails.
export const maxDuration = 300;

/**
 * Scheduled check of the bookings inbox (vercel.json crons, plus any outside
 * pinger). Back-office page loads also trigger checks, so this is the
 * backstop for quiet stretches when nobody has the back office open.
 * Vercel sends CRON_SECRET as a bearer token.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const summary = await pollMailboxIfDue();
  return NextResponse.json(summary ?? { skipped: "not due" });
}
