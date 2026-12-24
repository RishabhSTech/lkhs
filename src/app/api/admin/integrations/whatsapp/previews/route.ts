import { NextResponse } from "next/server";
import { getCurrentAdminUser } from "@/lib/auth/current-user";
import { SETTINGS_ROLES } from "@/lib/auth/roles";
import { db } from "@/lib/db";
import { normalizeWhatsAppPhone } from "@/lib/whatsapp/phone";
import { loadMessagePreviews } from "@/lib/whatsapp/previews";
import { sendAllPreviews } from "@/lib/whatsapp/send-previews";
import { isCustomerServiceWindowOpen } from "@/lib/whatsapp/team";

export const maxDuration = 60;

/**
 * Sends the signed-in admin every message preview on WhatsApp, at their own
 * saved number only. WhatsApp allows these (with their buttons) only within
 * 24 hours of the person's last message to the number.
 */
export async function POST(request: Request) {
  const { user } = await getCurrentAdminUser();
  if (!SETTINGS_ROLES.includes(user.role)) {
    return NextResponse.json({ error: "Only the owner and admins can send these." }, { status: 403 });
  }
  const body = (await request.json().catch(() => ({}))) as { home?: unknown };
  const home = typeof body.home === "string" ? body.home : null;

  const row = await db.user.findUnique({ where: { id: user.id }, select: { phone: true } });
  const phone = normalizeWhatsAppPhone(row?.phone ?? null);
  if (!phone) return NextResponse.json({ error: "Your account has no WhatsApp number saved." }, { status: 400 });

  if (!(await isCustomerServiceWindowOpen(phone))) {
    return NextResponse.json(
      {
        error:
          "WhatsApp only lets the bot send these within 24 hours of your last message to it. Send \"previews\" to the Lime Kraft Stays number and they'll come straight back, or send \"Hi\" and press this again.",
      },
      { status: 409 },
    );
  }

  const page = await loadMessagePreviews(home);
  const result = await sendAllPreviews(phone, user.id, page.previews);
  if (result.error) {
    return NextResponse.json({ error: `Sent ${result.sent} of ${result.total}, then Meta refused one: ${result.error}` }, { status: 502 });
  }
  return NextResponse.json({ sent: result.sent });
}
