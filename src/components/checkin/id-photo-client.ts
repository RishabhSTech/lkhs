"use client";

import type { GovtIdType } from "@/lib/checkin/id-numbers";

/**
 * Browser side of an ID photo: shrink it, upload it to the private bucket
 * through a signed link, then ask the site to read the name and number off
 * it. `ref` is the booking code (lead) or the share token (group member).
 */

export type IdReading = { name: string; idType: GovtIdType | null; idNumber: string };

const MAX_EDGE = 1800;

/** Phone photos are often 4-8 MB; 1800px JPEG keeps text sharp at ~300 KB,
 * which uploads fast on hotel Wi-Fi and fits the reader's image limit. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  if (file.type === "application/pdf") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob ?? file;
  } catch {
    return file;
  }
}

export async function uploadIdPhoto(ref: string, file: File): Promise<string> {
  const blob = await shrinkPhoto(file);
  const contentType = blob.type || file.type;
  const presign = await fetch(`/api/checkin/${encodeURIComponent(ref)}/upload-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contentType, size: blob.size }),
  });
  const data = await presign.json().catch(() => null);
  if (!presign.ok) throw new Error(data?.error ?? "Could not start the upload.");

  const put = await fetch(data.uploadUrl, { method: "PUT", headers: { "Content-Type": contentType }, body: blob });
  if (!put.ok) throw new Error("The photo didn't upload. Please try again.");
  return data.key as string;
}

export async function readIdPhoto(ref: string, key: string): Promise<IdReading | null> {
  try {
    const res = await fetch(`/api/checkin/${encodeURIComponent(ref)}/read-id`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.reading ?? null;
  } catch {
    return null;
  }
}

export async function sendJson(url: string, method: string, body: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? "Something went wrong. Please try again.");
  return data;
}
