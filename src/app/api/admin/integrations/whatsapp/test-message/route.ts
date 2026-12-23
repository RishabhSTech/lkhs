import { NextResponse } from "next/server";
import { getCurrentAdminUser } from "@/lib/auth/current-user";
import { db } from "@/lib/db";
import { normalizeWhatsAppPhone } from "@/lib/whatsapp/phone";
import { sendToTeamMember } from "@/lib/whatsapp/team";

/**
 * Sends the signed-in owner one test message on WhatsApp, at their own saved
 * phone and nobody else's. Uses the same path as booking updates: plain text
 * inside their 24-hour window, the approved template outside it.
 */
export async function POST() {
  const { user } = await getCurrentAdminUser();
  if (user.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Only the owner can send a test message." }, { status: 403 });
  }
  const row = await db.user.findUnique({ where: { id: user.id }, select: { phone: true } });
  const phone = normalizeWhatsAppPhone(row?.phone ?? null);
  if (!phone) {
    return NextResponse.json({ error: "Your account has no WhatsApp number saved." }, { status: 400 });
  }
  const result = await sendToTeamMember(
    { id: user.id, phone },
    "Test from the Lime Kraft Stays team bot: WhatsApp sending works. Reply to this message to test the assistant.",
  );
  if (result.status === "FAILED") return NextResponse.json({ error: result.error ?? "Meta refused it." }, { status: 502 });
  return NextResponse.json({ status: result.status });
}
