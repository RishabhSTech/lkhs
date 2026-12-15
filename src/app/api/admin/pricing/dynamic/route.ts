import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { guardApi, inScope, outOfScope } from "@/lib/auth/guards";
import { INVENTORY_ROLES } from "@/lib/auth/roles";
import { enqueueChannelSync } from "@/lib/queue";

const percent = z.number().min(0, "Percentages can't be negative.").max(100, "Keep percentages at 100 or below.");

const schema = z
  .object({
    propertyId: z.string().min(1),
    isEnabled: z.boolean(),
    minPrice: z.number().positive("The lowest price must be above zero.").nullable(),
    maxPrice: z.number().positive("The highest price must be above zero.").nullable(),
    demandEnabled: z.boolean(),
    highDemandThreshold: z.number().int().min(1).max(100),
    highDemandMarkup: percent,
    lowDemandThreshold: z.number().int().min(0).max(100),
    lowDemandDiscount: percent,
    lowDemandWithinDays: z.number().int().min(0).max(365),
    gapEnabled: z.boolean(),
    gapMaxNights: z.number().int().min(1).max(7),
    gapDiscount: percent,
  })
  .refine((v) => v.minPrice == null || v.maxPrice == null || v.minPrice <= v.maxPrice, {
    message: "The lowest price can't be above the highest price.",
  })
  .refine((v) => v.lowDemandThreshold < v.highDemandThreshold, {
    message: "The quiet level has to be below the busy level.",
  });

export async function PUT(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the dynamic pricing settings." },
      { status: 400 },
    );
  }
  const { propertyId, ...data } = parsed.data;
  const auth = await guardApi(INVENTORY_ROLES);
  if ("error" in auth) return auth.error;
  const { user, scope } = auth;
  if (!inScope(scope, propertyId)) return outOfScope();

  const property = await db.property.findUnique({ where: { id: propertyId }, select: { name: true } });
  if (!property) {
    return NextResponse.json({ error: "That property no longer exists." }, { status: 404 });
  }

  await db.dynamicPricing.upsert({
    where: { propertyId },
    create: { propertyId, ...data },
    update: data,
  });

  await db.auditLog.create({
    data: {
      userId: user.id,
      userName: user.name,
      action: "DYNAMIC_PRICING_UPDATED",
      entityType: "DynamicPricing",
      entityId: propertyId,
      summary: `${property.name} · dynamic pricing ${data.isEnabled ? "on" : "off"}`,
    },
  });

  const links = await db.channelProperty.findMany({
    where: { propertyId, externalListingId: { not: null } },
    select: { id: true },
  });
  await Promise.all(
    links.map((link) => enqueueChannelSync({ channelPropertyId: link.id, reason: "RATE_CHANGED" })),
  );

  return NextResponse.json({ ok: true });
}
