import { NextResponse } from "next/server";
import { z } from "zod";
import { readPrivateObject } from "@/lib/storage/s3";
import { openCheckin } from "@/lib/checkin/route-helpers";
import { readIdDocument } from "@/lib/checkin/read-id-server";
import { MAX_ID_PHOTO_BYTES, isIdPhotoKeyFor, mediaTypeForKey } from "@/lib/checkin/storage-keys";

/**
 * Reads the name and ID number off a photo the guest just uploaded, so the
 * form can prefill them for a tap to confirm. Saves nothing: the guest still
 * confirms (or fixes) before the guest routes store anything. When the photo
 * can't be read, `reading` is null and the form asks the guest to type.
 */
const schema = z.object({ key: z.string().max(200) });

export const maxDuration = 60;

export async function POST(request: Request, { params }: RouteContext<"/api/checkin/[code]/read-id">) {
  const { code } = await params;
  const opened = await openCheckin(request, code, {
    perIp: { bucket: "checkin-read-id-ip", limit: 30, windowSeconds: 600 },
    // Each read costs money, so cap a booking at a few tries per adult a day.
    perBooking: { bucket: "checkin-read-id", limit: 60, windowSeconds: 86_400 },
  });
  if ("error" in opened) return opened.error;
  const { reservation } = opened.access;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !isIdPhotoKeyFor(reservation.id, parsed.data.key)) {
    return NextResponse.json({ error: "Upload the ID photo again." }, { status: 400 });
  }
  const mediaType = mediaTypeForKey(parsed.data.key);
  const object = mediaType ? await readPrivateObject(parsed.data.key, MAX_ID_PHOTO_BYTES) : null;
  if (!object || !mediaType) return NextResponse.json({ reading: null });

  const reading = await readIdDocument(object.bytes, mediaType);
  return NextResponse.json({ reading }, { headers: { "Cache-Control": "no-store" } });
}
