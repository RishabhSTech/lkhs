import { NextResponse } from "next/server";
import { getCurrentAdminUser } from "@/lib/auth/current-user";
import { db } from "@/lib/db";
import { readISODate, indiaToday } from "@/lib/whatsapp/assistant-helpers";
import { buildDailyDigest } from "@/lib/whatsapp/digest";
import { formatDailyDigest } from "@/lib/whatsapp/digest-format";
import { normalizeWhatsAppPhone } from "@/lib/whatsapp/phone";
import { sendToTeamMember } from "@/lib/whatsapp/team";

/**
 * Sends the signed-in owner the plan for one day (check-ins with money to
 * collect, and check-outs) on WhatsApp, at their own saved phone only.
 * The same message as the 9 PM plan, for any day they pick (default today).
 */
export async function POST(request: Request) {
  const { user } = await getCurrentAdminUser();
  if (user.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Only the owner can send this." }, { status: 403 });
  }
  const body = (await request.json().catch(() => ({}))) as { day?: unknown };
  const day = body.day === undefined || body.day === "" ? indiaToday() : readISODate(body.day);
  if (!day) return NextResponse.json({ error: "Pick a valid day." }, { status: 400 });

  const row = await db.user.findUnique({ where: { id: user.id }, select: { phone: true } });
  const phone = normalizeWhatsAppPhone(row?.phone ?? null);
  if (!phone) {
    return NextResponse.json({ error: "Your account has no WhatsApp number saved." }, { status: 400 });
  }

  const text = formatDailyDigest(await buildDailyDigest(day));
  const result = await sendToTeamMember({ id: user.id, phone }, text);
  if (result.status === "FAILED") return NextResponse.json({ error: result.error ?? "Meta refused it." }, { status: 502 });
  return NextResponse.json({ status: result.status, day });
}
