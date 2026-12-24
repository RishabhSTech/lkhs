import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { guardApi, inScope, outOfScope } from "@/lib/auth/guards";
import { SETTINGS_ROLES } from "@/lib/auth/roles";
import { GUEST_DETAIL_FIELDS } from "@/lib/property/guest-details";

type RouteParams = { params: Promise<{ id: string }> };

/**
 * Saves the home's details for the automatic guest WhatsApp messages. An
 * empty field removes the saved value, so the message falls back to its
 * default line. Owner and admins only, since the Wi-Fi password and house
 * code are in here; the audit log records which fields changed, never their values.
 */
export async function PUT(request: Request, { params }: RouteParams) {
  const { id: propertyId } = await params;
  const auth = await guardApi(SETTINGS_ROLES, "Only the owner and admins can change these.");
  if ("error" in auth) return auth.error;
  if (!inScope(auth.scope, propertyId)) return outOfScope();

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Nothing to save." }, { status: 400 });

  const property = await db.property.findUnique({ where: { id: propertyId }, select: { name: true } });
  if (!property) return NextResponse.json({ error: "That home doesn't exist." }, { status: 404 });

  const changed: string[] = [];
  for (const field of GUEST_DETAIL_FIELDS) {
    if (!(field.kind in body)) continue;
    const raw = body[field.kind];
    if (raw !== null && typeof raw !== "string") {
      return NextResponse.json({ error: `${field.label} should be text.` }, { status: 400 });
    }
    const value = (raw ?? "").trim();
    if (value.length > field.max) {
      return NextResponse.json({ error: `${field.label} is too long (${field.max} characters at most).` }, { status: 400 });
    }
    const where = { propertyId_kind: { propertyId, kind: field.kind } };
    const existing = await db.propertyGuestMessage.findUnique({ where, select: { body: true } });
    if ((existing?.body ?? "") === value) continue;
    if (value) {
      await db.propertyGuestMessage.upsert({
        where,
        create: { propertyId, kind: field.kind, body: value, updatedById: auth.user.id },
        update: { body: value, updatedById: auth.user.id },
      });
    } else if (existing) {
      await db.propertyGuestMessage.delete({ where });
    }
    changed.push(field.label);
  }

  if (changed.length) {
    await db.auditLog.create({
      data: {
        userId: auth.user.id,
        userName: auth.user.name,
        action: "PROPERTY_GUEST_DETAILS_UPDATED",
        entityType: "Property",
        entityId: propertyId,
        summary: `Guest WhatsApp details updated for ${property.name}: ${changed.join(", ")}`,
      },
    });
  }
  return NextResponse.json({ changed });
}
