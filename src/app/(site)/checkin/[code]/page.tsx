import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { IdCard, MapPin } from "lucide-react";
import { SiteHeader } from "@/components/site/site-header";
import { EmptyState } from "@/components/site/empty-state";
import { LeadCheckin } from "@/components/checkin/lead-checkin";
import { db } from "@/lib/db";
import { clientIp, isOverLimit } from "@/lib/rate-limit";
import { formatDateLong } from "@/lib/format";
import { absoluteUrl } from "@/lib/seo/site";
import { maskIdNumber } from "@/lib/checkin/id-numbers";
import { summarizeGuest } from "@/lib/checkin/guest-summary";
import { makeShareToken } from "@/lib/checkin/share-token";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Digital check-in",
  robots: { index: false },
};

/** Public, unauthenticated lookup by `code`, same defence as the
 * booking-confirmation page this mirrors (see that page's comment). */
async function isRateLimited(): Promise<boolean> {
  const hdrs = await headers();
  const key = `ratelimit:checkin-page:${clientIp(hdrs)}`;
  return isOverLimit(key, { limit: 30, windowSeconds: 600 });
}

/**
 * The lead guest's check-in page, linked from the DIGITAL_CHECKIN email.
 * Full ID numbers never reach this page, not even the lead's own: every
 * saved guest shows as name, ID type and last 4 digits.
 */
export default async function DigitalCheckinPage({ params }: PageProps<"/checkin/[code]">) {
  const { code } = await params;

  if (await isRateLimited()) notFound();

  const reservation = await db.reservation.findUnique({
    where: { code },
    include: {
      property: { select: { name: true, locationArea: true, city: true } },
      reservationGuests: {
        orderBy: [{ isPrimary: "desc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          isPrimary: true,
          idType: true,
          idNumber: true,
          idDocumentUrl: true,
          idDocumentKey: true,
        },
      },
    },
  });
  if (!reservation) notFound();

  const primary = reservation.reservationGuests.find((g) => g.isPrimary);
  const others = reservation.reservationGuests.filter((g) => !g.isPrimary).map(summarizeGuest);

  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <div className="mx-auto w-full max-w-2xl px-4 py-10 sm:px-6 lg:py-16">
          <div className="text-center">
            <div className="mx-auto grid size-14 place-items-center rounded-full bg-brand-blue">
              <IdCard className="size-7 text-brand-ivory" strokeWidth={2.25} />
            </div>
            <h1 className="mt-6 font-heading text-4xl leading-tight text-foreground sm:text-5xl">Digital check-in</h1>
            <p className="mt-3 flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
              <MapPin className="size-3.5" />
              {reservation.property.name} · {reservation.property.locationArea}, {reservation.property.city}
            </p>
          </div>

          <div className="mt-8">
            {reservation.status === "CANCELLED" ? (
              <EmptyState
                title="This booking was cancelled"
                description="Digital check-in isn't needed - if this doesn't look right, message us with your booking reference."
              />
            ) : reservation.status === "PENDING" ? (
              <EmptyState
                title="Not confirmed yet"
                description="Digital check-in opens once your booking is confirmed and paid - we'll email you this link fresh at that point."
              />
            ) : (
              <LeadCheckin
                code={reservation.code}
                adults={reservation.adults}
                childCount={reservation.children}
                arriveBy={formatDateLong(reservation.checkIn)}
                propertyName={reservation.property.name}
                shareUrl={absoluteUrl(`/checkin/join/${makeShareToken(reservation.id)}`)}
                initialLead={{
                  name: primary?.name ?? "",
                  idType: primary?.idType ?? null,
                  maskedIdNumber: maskIdNumber(primary?.idNumber),
                  hasPhoto: Boolean(primary?.idDocumentKey || primary?.idDocumentUrl),
                  done: Boolean(primary?.idNumber && primary?.idType),
                }}
                initialOthers={others}
              />
            )}
          </div>
        </div>
      </main>
    </>
  );
}
