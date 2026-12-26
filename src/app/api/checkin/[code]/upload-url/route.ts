import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createPrivateUploadUrl, isPrivateStorageConfigured } from "@/lib/storage/s3";
import { openCheckin } from "@/lib/checkin/route-helpers";
import { ID_PHOTO_TYPES, MAX_ID_PHOTO_BYTES, idPhotoKey, type IdPhotoContentType } from "@/lib/checkin/storage-keys";

/**
 * Signed upload for one guest ID photo, from the lead's check-in page or the
 * share link. Goes to the PRIVATE bucket only: if none is configured this
 * refuses rather than fall back to the public media bucket. Returns the
 * object key, never a URL, and the key is what the guest rows store.
 */
const schema = z.object({
  contentType: z.enum(Object.keys(ID_PHOTO_TYPES) as [IdPhotoContentType, ...IdPhotoContentType[]]),
  size: z.number().int().positive().max(MAX_ID_PHOTO_BYTES),
});

export async function POST(request: Request, { params }: RouteContext<"/api/checkin/[code]/upload-url">) {
  if (!isPrivateStorageConfigured()) {
    return NextResponse.json(
      { error: "ID uploads aren't set up yet. Please message us your ID instead." },
      { status: 503 },
    );
  }

  const { code } = await params;
  const opened = await openCheckin(request, code, {
    perIp: { bucket: "checkin-upload-ip", limit: 40, windowSeconds: 600 },
    perBooking: { bucket: "checkin-upload", limit: 80, windowSeconds: 3600 },
  });
  if ("error" in opened) return opened.error;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Upload a photo (JPG, PNG or WebP) or a PDF under 8 MB." }, { status: 400 });
  }

  const { contentType, size } = parsed.data;
  const key = idPhotoKey(opened.access.reservation.id, randomUUID(), contentType);
  const uploadUrl = await createPrivateUploadUrl(key, contentType, size);
  return NextResponse.json({ uploadUrl, key });
}
