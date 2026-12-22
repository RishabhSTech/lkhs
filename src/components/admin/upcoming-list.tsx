import Link from "next/link";
import type { BookingSource } from "@prisma/client";
import { Badge } from "@/components/ui/badge";
import { formatINR, stayDateParts } from "@/lib/format";
import { SOURCE_LABELS, sourceBadgeClass } from "@/lib/admin/sources";

type UpcomingReservation = {
  id: string;
  checkIn: Date | string;
  checkOut: Date | string;
  source: BookingSource;
  total: number | string | { toString(): string };
  guest: { name: string };
  property: { name: string };
};

/** Stay dates in a box so the team can read them at a glance. */
export function StayDateBox({ checkIn, checkOut }: { checkIn: Date | string; checkOut: Date | string }) {
  const { days, months, nights, label } = stayDateParts(checkIn, checkOut);
  return (
    <div
      className="flex w-[4.75rem] shrink-0 flex-col items-center justify-center rounded-xl border border-primary/15 bg-accent px-1.5 py-2 text-center text-accent-foreground"
      aria-label={`${label}, ${nights} night${nights === 1 ? "" : "s"}`}
      title={label}
    >
      <span className="text-[0.6875rem] font-semibold uppercase leading-none tracking-wide opacity-80">
        {months}
      </span>
      <span className="mt-1 whitespace-nowrap text-lg font-bold leading-none tabular-nums">
        {days}
      </span>
      <span className="mt-1 text-[0.6875rem] leading-none opacity-70">
        {nights} night{nights === 1 ? "" : "s"}
      </span>
    </div>
  );
}

export function UpcomingList({ reservations }: { reservations: UpcomingReservation[] }) {
  return (
    <ul className="divide-y divide-border">
      {reservations.map((reservation) => (
        <li key={reservation.id} className="py-3 first:pt-0 last:pb-0">
          <Link
            href={`/admin/reservations?id=${reservation.id}`}
            className="flex items-center gap-3 active:opacity-70"
          >
            <StayDateBox checkIn={reservation.checkIn} checkOut={reservation.checkOut} />
            <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
              <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                <p className="truncate text-sm font-medium text-foreground">
                  {reservation.guest.name}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {reservation.property.name}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2.5">
                <Badge className={sourceBadgeClass(reservation.source)}>
                  {SOURCE_LABELS[reservation.source]}
                </Badge>
                <span className="text-sm font-medium tabular-nums text-foreground">
                  {formatINR(Number(reservation.total))}
                </span>
              </div>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
