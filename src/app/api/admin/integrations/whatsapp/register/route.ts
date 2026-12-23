import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentAdminUser } from "@/lib/auth/current-user";
import { registerWhatsAppNumber } from "@/lib/whatsapp/client";

const schema = z.object({ pin: z.string().regex(/^\d{6}$/, "The PIN must be exactly 6 digits.") });

/** Registers the team WhatsApp number with Meta, using a PIN the owner types in Settings. */
export async function POST(request: Request) {
  const { user } = await getCurrentAdminUser();
  if (user.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Only the owner can register the WhatsApp number." }, { status: 403 });
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Enter a 6-digit PIN." }, { status: 400 });
  }

  const result = await registerWhatsAppNumber(parsed.data.pin);
  await db.auditLog.create({
    data: {
      userId: user.id,
      userName: user.name,
      action: "SETTINGS_UPDATED",
      entityType: "Integration",
      entityId: "whatsapp",
      summary: result.ok
        ? `${user.name} registered the team WhatsApp number`
        : `${user.name} tried to register the team WhatsApp number: ${result.error}`,
    },
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 502 });
  return NextResponse.json({ registered: true });
}
