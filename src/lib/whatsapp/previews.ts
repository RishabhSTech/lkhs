import { db } from "@/lib/db";
import { addDays, parseISODate, toISODate } from "@/lib/dates";
import { operatingProperty } from "@/lib/property/back-office";
import { indiaToday } from "@/lib/whatsapp/assistant-helpers";
import { getMessageTemplates, getWhatsAppDisplayNumber } from "@/lib/whatsapp/client";
import { buildDailyDigest, buildMorningSummary } from "@/lib/whatsapp/digest";
import { dayLabel, formatDailyDigest, formatMorningSummary, shortHomeName, shortTime } from "@/lib/whatsapp/digest-format";
import { mapLink } from "@/lib/whatsapp/guest-journey-plan";
import { firstName, whatsappStartLink } from "@/lib/whatsapp/guest-link";
import { buildGuestPreviews, buildTeamPreviews, type MessagePreview, type PreviewSample } from "@/lib/whatsapp/preview-format";

const PIECES = ["LOCATION", "CHECK_IN", "WIFI", "WIFI_NAME", "WIFI_PASSWORD", "HOUSE_CODE", "HOST_CONTACT", "GOOD_TO_KNOW", "LOCAL_TIPS"] as const;
type Piece = (typeof PIECES)[number];

export const PIECE_LABELS: Record<Piece, string> = {
  LOCATION: "Google Maps location",
  CHECK_IN: "How to check in",
  WIFI: "Wi-Fi note (older one-line version)",
  WIFI_NAME: "Wi-Fi name",
  WIFI_PASSWORD: "Wi-Fi password",
  HOUSE_CODE: "House code",
  HOST_CONTACT: "Host contact",
  GOOD_TO_KNOW: "Good to know",
  LOCAL_TIPS: "Local tips",
};

export type PreviewPage = {
  /** False when Meta couldn't be asked for the templates' words. */
  templatesRead: boolean;
  homes: { id: string; name: string }[];
  homeId: string | null;
  homeName: string | null;
  /** Saved pieces this home doesn't have yet; the messages use a fallback line for each. */
  missingPieces: string[];
  sample: PreviewSample;
  previews: MessagePreview[];
};

/**
 * Every message the number sends, filled in for one home (the first one when
 * none is picked) and a made-up guest, with the templates' current words read
 * live from Meta and the 8 AM and 9 PM messages built from real bookings.
 */
async function loadSample(homeId?: string | null) {
  const homes = await db.property.findMany({
    where: operatingProperty,
    orderBy: { name: "asc" },
    select: { id: true, name: true, latitude: true, longitude: true, addressLine: true, city: true, checkOutBy: true },
  });
  const home = homes.find((h) => h.id === homeId) ?? homes[0] ?? null;

  const [number, saved] = await Promise.all([
    getWhatsAppDisplayNumber(),
    home
      ? db.propertyGuestMessage.findMany({ where: { propertyId: home.id, kind: { in: [...PIECES] } }, select: { kind: true, body: true } })
      : Promise.resolve([]),
  ]);
  const piece = (kind: Piece) => saved.find((r) => r.kind === kind)?.body?.trim() || null;

  const today = indiaToday();
  const arrives = toISODate(addDays(parseISODate(today), 2));
  const leaves = toISODate(addDays(parseISODate(today), 4));
  const code = "LK-2026SAMPLE";
  const guestName = "Ananya Sharma";
  const homeName = home ? shortHomeName(home.name) : "Your home";

  const sample: PreviewSample = {
    guestName,
    name: firstName(guestName),
    home: homeName,
    arrives: dayLabel(arrives, true),
    leaves: dayLabel(leaves, true),
    guests: 4,
    code,
    checkout: shortTime(home?.checkOutBy),
    mapLink: home
      ? mapLink({ latitude: home.latitude, longitude: home.longitude, address: `${home.addressLine}, ${home.city}` })
      : "https://maps.google.com/",
    location: piece("LOCATION"),
    checkInSteps: piece("CHECK_IN"),
    wifi: piece("WIFI"),
    wifiName: piece("WIFI_NAME"),
    wifiPassword: piece("WIFI_PASSWORD"),
    houseCode: piece("HOUSE_CODE"),
    hostContact: piece("HOST_CONTACT"),
    goodToKnow: piece("GOOD_TO_KNOW"),
    localTips: piece("LOCAL_TIPS"),
    inviteLink: number ? whatsappStartLink(number, code) : `https://wa.me/?text=${encodeURIComponent(`Hi, my booking is ${code}`)}`,
    guestPhone: "919876543210",
  };

  return {
    today,
    homes: homes.map((h) => ({ id: h.id, name: shortHomeName(h.name) })),
    homeId: home?.id ?? null,
    homeName: home ? homeName : null,
    // The older one-line Wi-Fi note isn't needed once the name and password are saved.
    missingPieces: PIECES.filter((k) => k !== "WIFI" && !piece(k)).map((k) => PIECE_LABELS[k]),
    sample,
  };
}

/** The sample guest and home alone, for answering a tap on a preview's button. */
export async function loadPreviewSample(homeId?: string | null): Promise<PreviewSample> {
  return (await loadSample(homeId)).sample;
}

export async function loadMessagePreviews(homeId?: string | null): Promise<PreviewPage> {
  const { today, sample, ...rest } = await loadSample(homeId);
  const [templates, plan, morning] = await Promise.all([
    getMessageTemplates(),
    buildDailyDigest(toISODate(addDays(parseISODate(today), 1))).then(formatDailyDigest),
    buildMorningSummary(today).then(formatMorningSummary),
  ]);

  return {
    ...rest,
    templatesRead: templates !== null,
    sample,
    previews: [...buildGuestPreviews(templates ?? [], sample), ...buildTeamPreviews({ plan, morning, s: sample })],
  };
}
