/**
 * Linking a guest's WhatsApp to their booking. Most OTA bookings reach the
 * site without a phone number, so the host pastes an invite into the
 * Airbnb or Booking.com chat; the guest taps it, WhatsApp opens with their
 * booking code already typed, and their first message tells the site whose
 * number it is.
 */

/** Booking codes look like LK-2026K283 or LK-2026XFO9CT. */
const BOOKING_CODE = /\bLK-[A-Z0-9]{4,12}\b/i;

export function findBookingCode(text: string | null | undefined): string | null {
  const match = BOOKING_CODE.exec(text ?? "");
  return match ? match[0].toUpperCase() : null;
}

export function whatsappStartLink(numberDigits: string, code: string): string {
  return `https://wa.me/${numberDigits}?text=${encodeURIComponent(`Hi, my booking is ${code}`)}`;
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name.trim();
}

/** What the host pastes into the booking site's chat. */
export function guestInviteText(args: { guestName: string; link: string }): string {
  return `Hi ${firstName(args.guestName)}! 👋 Thank you for booking with Lime Kraft Stays, we're so happy to be hosting you. 🏡 To get your check-in details and reach our team easily during your stay, say hello to us on WhatsApp here: ${args.link}`;
}

/** The reply when a guest's message names their booking. */
export function linkedReply(args: { guestName: string; home: string; code: string }): string {
  return `Thank you, ${firstName(args.guestName)}, and a very warm welcome to Lime Kraft Stays! 🎉 This chat is now connected to your booking ${args.code} at ${args.home}. We'll send your check-in details right here, and you can message us on this number any time during your stay. We're looking forward to hosting you! 😊`;
}
