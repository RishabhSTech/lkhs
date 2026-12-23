import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentAdminUser } from "@/lib/auth/current-user";
import { subscribeAppToWhatsAppAccount } from "@/lib/whatsapp/client";

/** Turns on delivery of the team WhatsApp account's incoming messages to the site's webhook. */
export async function POST() {
  const { user } = await getCurrentAdminUser();
  if (user.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Only the owner can change the WhatsApp connection." }, { status: 403 });
  }

  const result = await subscribeAppToWhatsAppAccount();
  await db.auditLog.create({
    data: {
      userId: user.id,
      userName: user.name,
      action: "SETTINGS_UPDATED",
      entityType: "Integration",
      entityId: "whatsapp",
      summary: result.ok
        ? `${user.name} turned on incoming WhatsApp messages for the team bot`
        : `${user.name} tried to turn on incoming WhatsApp messages: ${result.error}`,
    },
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 502 });
  return NextResponse.json({ subscribed: true });
}
