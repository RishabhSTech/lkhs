/**
 * Object keys for check-in ID photos in the private bucket:
 *   checkin/<reservationId>/<uuid>.<ext>
 * The server picks every key; anything a browser sends back is checked here
 * so one booking can never point at another booking's photo.
 */

export const ID_PHOTO_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
} as const;
export type IdPhotoContentType = keyof typeof ID_PHOTO_TYPES;

export const MAX_ID_PHOTO_BYTES = 8 * 1024 * 1024;

const KEY_PATTERN = /^checkin\/([A-Za-z0-9_-]{6,60})\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/;

export function idPhotoKey(reservationId: string, uuid: string, contentType: IdPhotoContentType): string {
  return `checkin/${reservationId}/${uuid}.${ID_PHOTO_TYPES[contentType]}`;
}

/** Every ID photo of one booking sits under this prefix. */
export function idPhotoPrefix(reservationId: string): string {
  return `checkin/${reservationId}/`;
}

export function isIdPhotoKeyFor(reservationId: string, key: string | null | undefined): key is string {
  if (!key) return false;
  const match = KEY_PATTERN.exec(key);
  return Boolean(match && match[1] === reservationId);
}

export function mediaTypeForKey(key: string): IdPhotoContentType | null {
  const ext = key.split(".").pop();
  const entry = Object.entries(ID_PHOTO_TYPES).find(([, e]) => e === ext);
  return entry ? (entry[0] as IdPhotoContentType) : null;
}
