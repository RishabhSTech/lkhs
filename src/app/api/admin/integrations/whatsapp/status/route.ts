import { NextResponse } from "next/server";
import { getCurrentAdminUser } from "@/lib/auth/current-user";
import { getWhatsAppConnectionStatus } from "@/lib/whatsapp/client";

/** Reads back from Meta how the team number and its webhook subscription look. Owner only, read-only. */
export async function GET() {
  const { user } = await getCurrentAdminUser();
  if (user.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Only the owner can check the WhatsApp connection." }, { status: 403 });
  }
  const status = await getWhatsAppConnectionStatus();
  if ("error" in status) return NextResponse.json(status, { status: 502 });
  return NextResponse.json(status);
}
