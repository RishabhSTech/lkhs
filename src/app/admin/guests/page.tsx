import Link from "next/link";
import { AdminPage, PageHeader } from "@/components/admin/page-header";
import { RowLink } from "@/components/admin/navigation-progress";
import { db } from "@/lib/db";
import { formatDateLong, formatINR } from "@/lib/format";
import { EmptyState } from "@/components/site/empty-state";
import { requirePortfolioAccess } from "@/lib/auth/guards";
import { BOOKING_WRITE_ROLES, OFFICE_ROLES } from "@/lib/auth/roles";
import { DeleteGuestButton } from "@/components/admin/delete-guest-button";

export const dynamic = "force-dynamic";

export default async function GuestsPage() {
  const { user } = await requirePortfolioAccess(OFFICE_ROLES);
  const canDelete = BOOKING_WRITE_ROLES.includes(user.role);
  const guests = await db.guest.findMany({
    include: {
      reservations: {
        include: { property: { select: { name: true } } },
        orderBy: { checkIn: "desc" },
      },
    },
    // Every guest: the list used to stop at the first 60 names.
    orderBy: { name: "asc" },
  });

  const rows = guests.map((g) => {
    const totalRevenue = g.reservations.reduce(
      (sum, r) => sum + Number(r.total),
      0,
    );
    const propertyCounts = new Map<string, number>();
    for (const r of g.reservations) {
      propertyCounts.set(
        r.property.name,
        (propertyCounts.get(r.property.name) ?? 0) + 1,
      );
    }
    const preferred = [...propertyCounts.entries()].sort(
      (a, b) => b[1] - a[1],
    )[0]?.[0];

    return {
      id: g.id,
      // Their bookings, found by the most specific detail we hold.
      href: `/admin/reservations?q=${encodeURIComponent(g.email ?? g.phone ?? g.name)}`,
      name: g.name,
      email: g.email,
      phone: g.phone,
      bookings: g.reservations.length,
      totalRevenue,
      lastStay: g.reservations[0]?.checkOut ?? null,
      preferred,
    };
  });

  return (
    <AdminPage>
      <PageHeader
        title="Guests"
        description={`${guests.length} guest profiles across every channel.`}
      />

      {rows.length === 0 ? (
        <EmptyState className="mt-6" title="No guests yet" />
      ) : (
        <>
          <div className="mt-6 hidden overflow-x-auto soft-card lg:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left">
                  {["Guest", "Contact", "Bookings", "Total revenue", "Last stay", "Preferred property", ...(canDelete ? [""] : [])].map(
                    (h) => (
                      <th
                        key={h}
                        className="px-4 py-3 text-[0.6875rem] font-semibold tracking-wide text-muted-foreground uppercase"
                      >
                        {h}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((g) => (
                  <RowLink key={g.id} href={g.href} label={`Bookings for ${g.name}`}>
                    <td className="px-4 py-3 font-medium text-foreground">
                      {g.name}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {g.email && <span className="block">{g.email}</span>}
                      {g.phone && <span className="block">{g.phone}</span>}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-foreground">
                      {g.bookings}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-foreground">
                      {formatINR(g.totalRevenue)}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {g.lastStay ? formatDateLong(g.lastStay) : "-"}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {g.preferred ?? "-"}
                    </td>
                    {canDelete && (
                      <td className="px-2 py-1.5 text-right">
                        <DeleteGuestButton guestId={g.id} name={g.name} bookings={g.bookings} />
                      </td>
                    )}
                  </RowLink>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="mt-6 space-y-2.5 lg:hidden">
            {rows.map((g) => (
              <li key={g.id} className="relative">
                {canDelete && (
                  <div className="absolute right-2 bottom-2 z-10">
                    <DeleteGuestButton guestId={g.id} name={g.name} bookings={g.bookings} />
                  </div>
                )}
                <Link href={g.href} className="block soft-card p-4 pr-12 transition-colors active:bg-muted/60">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{g.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {g.email ?? g.phone}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-medium tabular-nums text-foreground">
                    {formatINR(g.totalRevenue)}
                  </span>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  {g.bookings} bookings
                  {g.lastStay && ` · last stay ${formatDateLong(g.lastStay)}`}
                </p>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </AdminPage>
  );
}
