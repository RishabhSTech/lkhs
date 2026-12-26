import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { IdCard, MapPin } from "lucide-react";
import { SiteHeader } from "@/components/site/site-header";
import { EmptyState } from "@/components/site/empty-state";
import { GuestSelfCheckin } from "@/components/checkin/guest-self-checkin";
import { db } from "@/lib/db";
import { clientIp, isOverLimit } from "@/lib/rate-limit";
import { formatDateLong } from "@/lib/format";
import { checkinProgress } from "@/lib/checkin/progress";
import { readShareToken } from "@/lib/checkin/share-token";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Add your ID for check-in",
  robots: { index: false },
  referrer: "no-referrer",
};

async function isRateLimited(): Promise<boolean> {
  const hdrs = await headers();
  return isOverLimit(`ratelimit:checkin-join-page:${clientIp(hdrs)}`, { limit: 30, windowSeconds: 600 });
}

/**
 * The share link the lead guest forwards to their group. Shows the home and
 * the arrival day so people know they're in the right place, and a count of
 * how many have checked in. Never a name, an ID or the booking code.
 */
export default async function JoinCheckinPage({ params }: PageProps<"/checkin/join/[token]">) {
  const { token: rawToken } = await params;
  let token = "";
  try {
    token = decodeURIComponent(rawToken ?? "");
  } catch {
    notFound();
  }
  if (await isRateLimited()) notFound();

  const reservationId = readShareToken(token);
  if (!reservationId) notFound();

  const reservation = await db.reservation.findUnique({
    where: { id: reservationId },
    select: {
      status: true,
      adults: true,
      children: true,
      checkIn: true,
      property: { select: { name: true, locationArea: true, city: true } },
      reservationGuests: { select: { isPrimary: true, idNumber: true, idDocumentKey: true } },
    },
  });
  if (!reservation) notFound();

  const progress = checkinProgress(reservation.adults, reservation.reservationGuests);
  const open = reservation.status === "CONFIRMED" || reservation.status === "COMPLETED";

  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <div className="mx-auto w-full max-w-xl px-4 py-10 sm:px-6 lg:py-16">
          <div className="text-center">
            <div className="mx-auto grid size-14 place-items-center rounded-full bg-brand-blue">
              <IdCard className="size-7 text-brand-ivory" strokeWidth={2.25} />
            </div>
            <h1 className="mt-6 font-heading text-3xl leading-tight text-foreground sm:text-4xl">Add your ID for check-in</h1>
            <p className="mt-3 flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
              <MapPin className="size-3.5" />
              {reservation.property.name} · {reservation.property.locationArea}, {reservation.property.city}
            </p>
          </div>

          <div className="mt-8">
            {open ? (
              <GuestSelfCheckin
                token={token}
                adults={reservation.adults}
                childCount={reservation.children}
                arriveBy={formatDateLong(reservation.checkIn)}
                initialDone={progress.done}
              />
            ) : (
              <EmptyState
                title="Check-in isn't open for this stay"
                description="Ask the person who booked to send you a fresh link."
              />
            )}
          </div>
        </div>
      </main>
    </>
  );
}
