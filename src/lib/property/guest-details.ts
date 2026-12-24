import type { PropertyGuestMessageKind } from "@prisma/client";

/** The per-home details the automatic guest WhatsApp messages use, as the home's admin page edits them. */
export const GUEST_DETAIL_FIELDS = [
  { kind: "LOCATION", label: "Google Maps location", hint: "Paste the home's Google Maps link.", max: 500, secret: false },
  { kind: "WIFI_NAME", label: "Wi-Fi name", hint: "The network name guests look for.", max: 100, secret: false },
  { kind: "WIFI_PASSWORD", label: "Wi-Fi password", hint: "Sent only in the guest's check-in message.", max: 100, secret: true },
  { kind: "HOUSE_CODE", label: "House code", hint: "The door or lockbox code. Sent only in the guest's check-in message.", max: 50, secret: true },
  { kind: "HOST_CONTACT", label: "Host contact", hint: "Name and phone, e.g. Priya, +91 98765 43210.", max: 200, secret: false },
  { kind: "GOOD_TO_KNOW", label: "Good to know", hint: "One or two lines: parking, quiet hours, anything guests should know.", max: 600, secret: false },
  { kind: "LOCAL_TIPS", label: "Local tips", hint: "A few favourite places nearby; sent when a guest taps Local tips.", max: 1500, secret: false },
] as const satisfies readonly { kind: PropertyGuestMessageKind; label: string; hint: string; max: number; secret: boolean }[];

export type GuestDetailKind = (typeof GUEST_DETAIL_FIELDS)[number]["kind"];
export const GUEST_DETAIL_KINDS = GUEST_DETAIL_FIELDS.map((f) => f.kind) as GuestDetailKind[];
