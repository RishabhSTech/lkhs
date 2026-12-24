import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarPlus, ExternalLink, Receipt, Sparkles } from "lucide-react";
import { QuickAddButton } from "@/components/admin/quick-add";
import { AdminPage, PageHeader } from "@/components/admin/page-header";
import { KpiCard } from "@/components/admin/kpi-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ListingEditor } from "@/components/admin/listing-editor";
import { PropertyDetailsEditor } from "@/components/admin/property-details-editor";
import { PhotoManager } from "@/components/admin/photo-manager";
import { BasePricingEditor } from "@/components/admin/base-pricing-editor";
import { PricingRuleEditor } from "@/components/admin/pricing-rule-editor";
import { DynamicPricingEditor } from "@/components/admin/dynamic-pricing-editor";
import { toEditorSettings } from "@/lib/pricing/quote";
import { DailyRateEditor } from "@/components/admin/daily-rate-editor";
import { ReviewRow } from "@/components/admin/review-row";
import { ReviewImportForm } from "@/components/admin/review-import-form";
import { PropertyStatusActions } from "@/components/admin/property-status-actions";
import { db } from "@/lib/db";
import { buildPL, PL_TRANSACTION_SELECT } from "@/lib/finance/calculations";
import { buildAdminReviewRows } from "@/lib/admin/review-rows";
import { SOURCE_LABELS, STATUS_LABELS, sourceBadgeClass, statusBadgeClass } from "@/lib/admin/sources";
import { addMonths, todayUTC } from "@/lib/dates";
import { formatDateRange, formatINR, formatINRCompact } from "@/lib/format";
import { requireAdminPage, inScope } from "@/lib/auth/guards";
import { OFFICE_ROLES, SETTINGS_ROLES } from "@/lib/auth/roles";
import { GuestDetailsEditor } from "@/components/admin/guest-details-editor";
import { GUEST_DETAIL_KINDS } from "@/lib/property/guest-details";

export const dynamic = "force-dynamic";

export default async function AdminPropertyPage({
  params,
}: PageProps<"/admin/properties/[id]">) {
  const { id } = await params;
  const { scope, user } = await requireAdminPage(OFFICE_ROLES);
  const canEditGuestDetails = SETTINGS_ROLES.includes(user.role);
  if (!inScope(scope, id)) notFound();

  const today = todayUTC();
  const pricingHorizon = addMonths(today, 3);

  const property = await db.property.findUnique({
    where: { id },
    include: {
      images: { orderBy: { sortOrder: "asc" } },
      amenities: { include: { amenity: true } },
      highlights: { orderBy: { sortOrder: "asc" } },
      thingsToKnow: { orderBy: { sortOrder: "asc" } },
      units: true,
      pricingRules: { orderBy: { priority: "desc" } },
      dailyRates: { where: { date: { gte: today, lte: pricingHorizon } }, orderBy: { date: "asc" } },
      dynamicPricing: true,
      transactions: { select: PL_TRANSACTION_SELECT },
      reviews: {
        include: {
          guest: { select: { name: true } },
          reservation: { select: { code: true, checkIn: true, checkOut: true } },
        },
        take: 100,
        orderBy: [{ isFeatured: "desc" }, { createdAt: "desc" }],
      },
      channelProperties: { include: { channel: true } },
      reservations: {
        include: { guest: { select: { name: true } } },
        orderBy: { checkIn: "desc" },
        take: 10,
      },
      cleaningTasks: {
        where: { status: { not: "READY" } },
        include: { assignedTo: { select: { name: true } } },
      },
      maintenanceTasks: { where: { status: { in: ["OPEN", "IN_PROGRESS"] } } },
    },
  });
  if (!property) notFound();

  // Only the owner and admins see these, since the Wi-Fi password and house code are among them.
  const guestDetails = canEditGuestDetails
    ? Object.fromEntries(
        (
          await db.propertyGuestMessage.findMany({
            where: { propertyId: property.id, kind: { in: GUEST_DETAIL_KINDS } },
            select: { kind: true, body: true },
          })
        ).map((r) => [r.kind, r.body]),
      )
    : {};

  const pl = buildPL(property.transactions);

  const reviewRows = buildAdminReviewRows(
    property.reviews.map((review) => ({
      ...review,
      property: { id: property.id, name: property.name, slug: property.slug },
    })),
  );
  const publishedRatings = property.reviews
    .filter((r) => r.status === "PUBLISHED")
    .map((r) => r.rating);
  const averageRating = publishedRatings.length
    ? publishedRatings.reduce((sum, r) => sum + r, 0) / publishedRatings.length
    : null;

  const amenityCatalog = await db.amenity.findMany({
    orderBy: [{ category: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, icon: true, category: true },
  });

  const listingValue = {
    isGuestFavourite: property.isGuestFavourite,
    checkInFrom: property.checkInFrom ?? "",
    checkInTo: property.checkInTo ?? "",
    checkOutBy: property.checkOutBy ?? "",
    amenities: property.amenities.map((a) => ({
      amenityId: a.amenityId,
      isUnavailable: a.isUnavailable,
      note: a.note,
    })),
    highlights: property.highlights.map((h) => ({
      code: h.code,
      subtitle: h.subtitle,
    })),
    thingsToKnow: property.thingsToKnow.map((t) => ({
      group: t.group,
      code: t.code,
      label: t.label,
    })),
  };

  return (
    <AdminPage>
      <Link
        href="/admin/properties"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-primary"
      >
        <ArrowLeft className="size-4" />
        Back to properties
      </Link>

      <div className="mt-4">
        <PageHeader
          title={property.name}
          description={`${property.locationArea}, ${property.city}`}
          actions={
            <>
              <QuickAddButton kind="booking" propertyId={property.id}>
                <CalendarPlus />
                Booking
              </QuickAddButton>
              <QuickAddButton kind="expense" propertyId={property.id} variant="outline">
                <Receipt />
                Expense
              </QuickAddButton>
              <QuickAddButton kind="cleaning" propertyId={property.id} variant="outline">
                <Sparkles />
                Cleaning
              </QuickAddButton>
              <Button
                render={<Link href={`/admin/finance/property/${property.id}`} />}
                variant="outline"
                size="sm"
              >
                Finance
              </Button>
              <PropertyStatusActions
                propertyId={property.id}
                propertyName={property.name}
                status={property.status}
                excludeFromBackOffice={property.excludeFromBackOffice}
              />
              <Button
                render={<Link href={`/stays/${property.slug}`} target="_blank" />}
                variant="outline"
                size="sm"
              >
                <ExternalLink />
                View listing
              </Button>
            </>
          }
        />
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Base price" value={formatINR(Number(property.basePrice))} />
        <KpiCard label="Revenue" value={formatINRCompact(pl.grossRevenue)} />
        <KpiCard label="Net income" value={formatINRCompact(pl.netOperatingIncome)} />
        <KpiCard
          label="Open issues"
          value={String(property.maintenanceTasks.length)}
          tone={property.maintenanceTasks.length > 0 ? "warning" : "default"}
        />
      </div>

      <Tabs defaultValue="overview" className="mt-6">
        <TabsList className="w-full max-w-4xl">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="listing">Listing</TabsTrigger>
          <TabsTrigger value="rooms">Rooms</TabsTrigger>
          <TabsTrigger value="pricing">Pricing</TabsTrigger>
          <TabsTrigger value="channels">Channels</TabsTrigger>
          <TabsTrigger value="reviews">Reviews</TabsTrigger>
          <TabsTrigger value="bookings">Bookings</TabsTrigger>
          <TabsTrigger value="ops">Operations</TabsTrigger>
          {canEditGuestDetails && <TabsTrigger value="guest-whatsapp">Guest WhatsApp</TabsTrigger>}
        </TabsList>

        <TabsContent value="overview" className="mt-5 space-y-5">
          <Card title="Photos" description="First photo is the hero shown across the site.">
            <PhotoManager
              propertyId={property.id}
              propertyName={property.name}
              photos={property.images.map((img) => ({ id: img.id, url: img.url, alt: img.alt }))}
            />
          </Card>

          <Card title="Details">
            <PropertyDetailsEditor
              propertyId={property.id}
              initial={{
                name: property.name,
                slug: property.slug,
                tagline: property.tagline ?? "",
                description: property.description,
              }}
            />
          </Card>

          <Card title={`Amenities (${property.amenities.length})`}>
            <ul className="flex flex-wrap gap-1.5">
              {property.amenities.map((a) => (
                <li key={a.amenityId}>
                  <Badge className="border-border bg-muted text-muted-foreground">
                    {a.amenity.name}
                  </Badge>
                </li>
              ))}
            </ul>
          </Card>
        </TabsContent>

        <TabsContent value="listing" className="mt-5">
          <ListingEditor
            propertyId={property.id}
            propertyName={property.name}
            maxGuests={property.maxGuests}
            amenityCatalog={amenityCatalog}
            initial={listingValue}
          />
        </TabsContent>

        <TabsContent value="rooms" className="mt-5">
          <Card title="Units">
            <ul className="divide-y divide-border">
              {property.units.map((unit) => (
                <li key={unit.id} className="flex items-center justify-between py-3 first:pt-0 last:pb-0">
                  <span className="text-sm font-medium text-foreground">
                    {unit.name}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {unit.maxGuests} guests · {unit.bedrooms} bed ·{" "}
                    {unit.bathrooms} bath
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </TabsContent>

        <TabsContent value="pricing" className="mt-5 space-y-5">
          <Card title="Base pricing">
            <BasePricingEditor
              propertyId={property.id}
              initial={{
                basePrice: Number(property.basePrice),
                cleaningFee: Number(property.cleaningFee),
              }}
            />
          </Card>

          <Card title="Pricing rules" description="Stacks on top of the base rate, highest priority first.">
            <PricingRuleEditor
              propertyId={property.id}
              rules={property.pricingRules.map((rule) => ({
                id: rule.id,
                name: rule.name,
                type: rule.type,
                adjustmentType: rule.adjustmentType,
                adjustmentValue: Number(rule.adjustmentValue),
                isActive: rule.isActive,
              }))}
            />
          </Card>

          <Card title="Date overrides" description="Takes precedence over the base rate and any rules for that night.">
            <DailyRateEditor
              propertyId={property.id}
              overrides={property.dailyRates.map((o) => ({
                date: o.date.toISOString().slice(0, 10),
                price: Number(o.price),
              }))}
            />
          </Card>

          <section className="soft-card p-5">
            <DynamicPricingEditor
              embedded
              propertyId={property.id}
              basePrice={Number(property.basePrice)}
              initial={toEditorSettings(property.dynamicPricing)}
            />
          </section>
        </TabsContent>

        <TabsContent value="channels" className="mt-5">
          <Card title="Channel connections">
            <ul className="divide-y divide-border">
              {property.channelProperties.map((cp) => (
                <li key={cp.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      {cp.channel.name}
                    </p>
                    {cp.externalListingId && (
                      <p className="font-mono text-xs text-muted-foreground">
                        {cp.externalListingId}
                      </p>
                    )}
                  </div>
                  <Badge
                    className={
                      cp.status === "CONNECTED"
                        ? "border-chart-1/25 bg-chart-1/10 text-chart-1"
                        : cp.status === "ERROR"
                          ? "border-destructive/25 bg-destructive/10 text-destructive"
                          : "border-border bg-muted text-muted-foreground"
                    }
                  >
                    {cp.status.toLowerCase().replace(/_/g, " ")}
                  </Badge>
                </li>
              ))}
            </ul>
          </Card>
        </TabsContent>

        <TabsContent value="reviews" className="mt-5">
          <Card
            title="Reviews"
            description={
              averageRating
                ? `${averageRating.toFixed(2)} average across ${publishedRatings.length} published review${publishedRatings.length === 1 ? "" : "s"}`
                : "No published reviews yet."
            }
          >
            <div className="mb-4 flex justify-end">
              <ReviewImportForm properties={[{ id: property.id, name: property.name }]} />
            </div>
            {reviewRows.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nothing here yet. Guest reviews appear automatically once a stay is over; anything from the
                channels can be added by hand above.
              </p>
            ) : (
              <ul className="-mx-5 divide-y divide-border">
                {reviewRows.map((review) => (
                  <ReviewRow key={review.id} review={review} />
                ))}
              </ul>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="bookings" className="mt-5">
          <Card title="Recent bookings">
            <ul className="divide-y divide-border">
              {property.reservations.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {r.guest.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateRange(r.checkIn, r.checkOut)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge className={sourceBadgeClass(r.source)}>
                      {SOURCE_LABELS[r.source]}
                    </Badge>
                    <Badge className={statusBadgeClass(r.status)}>
                      {STATUS_LABELS[r.status]}
                    </Badge>
                    <span className="text-sm font-medium tabular-nums text-foreground">
                      {formatINR(Number(r.total))}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </TabsContent>

        {canEditGuestDetails && (
          <TabsContent value="guest-whatsapp" className="mt-5">
            <Card
              title="Guest WhatsApp details"
              description="Filled into the automatic WhatsApp messages for this home's guests. The Wi-Fi password and house code go only into the check-in message, and only the owner and admins can see them here."
            >
              <GuestDetailsEditor propertyId={property.id} initial={guestDetails} />
            </Card>
          </TabsContent>
        )}

        <TabsContent value="ops" className="mt-5 space-y-5">
          <Card title="Cleaning queue">
            {property.cleaningTasks.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nothing pending - the home is turned over.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {property.cleaningTasks.map((task) => (
                  <li key={task.id} className="flex items-center justify-between py-2.5 text-sm first:pt-0 last:pb-0">
                    <span className="capitalize text-foreground">
                      {task.status.toLowerCase().replace(/_/g, " ")}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {task.assignedTo?.name ?? "Unassigned"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Open maintenance">
            {property.maintenanceTasks.length === 0 ? (
              <p className="text-sm text-muted-foreground">No open issues.</p>
            ) : (
              <ul className="divide-y divide-border">
                {property.maintenanceTasks.map((task) => (
                  <li key={task.id} className="flex items-center justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
                    <span className="text-foreground">{task.title}</span>
                    <Badge className="border-chart-4/25 bg-chart-4/10 text-chart-4">
                      {task.priority.toLowerCase()}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </TabsContent>
      </Tabs>
    </AdminPage>
  );
}

function Card({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="soft-card p-5">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      {description && (
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      )}
      <div className="mt-4">{children}</div>
    </section>
  );
}
