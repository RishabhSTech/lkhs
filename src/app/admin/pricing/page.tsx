import Link from "next/link";
import { AdminPage, PageHeader } from "@/components/admin/page-header";
import { db } from "@/lib/db";
import { buildQuote } from "@/lib/pricing/engine";
import { loadDynamicContext, toEditorSettings } from "@/lib/pricing/quote";
import { addDays, addMonths, toISODate, todayUTC } from "@/lib/dates";
import { formatINR } from "@/lib/format";
import { PricingRuleEditor } from "@/components/admin/pricing-rule-editor";
import { DailyRateEditor } from "@/components/admin/daily-rate-editor";
import { DynamicPricingEditor } from "@/components/admin/dynamic-pricing-editor";
import { NightPriceList } from "@/components/admin/night-price-list";

const PREVIEW_NIGHTS = 14;
import { requirePortfolioAccess } from "@/lib/auth/guards";
import { INVENTORY_ROLES } from "@/lib/auth/roles";

export const dynamic = "force-dynamic";

export default async function PricingPage() {
  await requirePortfolioAccess(INVENTORY_ROLES);
  const today = todayUTC();
  const horizon = addMonths(today, 3);

  const properties = await db.property.findMany({
    include: {
      pricingRules: { orderBy: { priority: "desc" } },
      dailyRates: { where: { date: { gte: today, lte: horizon } }, orderBy: { date: "asc" } },
      dynamicPricing: true,
    },
    orderBy: { name: "asc" },
  });

  const previewEnd = addDays(today, PREVIEW_NIGHTS);
  const dynamicContexts = await Promise.all(
    properties.map((p) => loadDynamicContext(p.id, today, previewEnd, p.dynamicPricing)),
  );

  return (
    <AdminPage>
      <PageHeader
        title="Pricing"
        description="Base rates, the rules layered on top of them, and automatic dynamic pricing."
      />

      <div className="mt-6 space-y-5">
        {properties.map((property, index) => {
          // Preview the next two weeks as a guest booking each night on its
          // own today would be quoted. Quoting the fortnight as one stay
          // would wrongly trigger stay-length rules (e.g. 7+ night discount).
          const overrides = Object.fromEntries(
            property.dailyRates.map((o) => [toISODate(o.date), Number(o.price)]),
          );
          const previewNights = Array.from({ length: PREVIEW_NIGHTS }, (_, i) => {
            const night = addDays(today, i);
            return buildQuote({
              basePrice: Number(property.basePrice),
              cleaningFee: 0,
              checkIn: night,
              checkOut: addDays(night, 1),
              rules: property.pricingRules,
              dailyRateOverrides: overrides,
              dynamic: dynamicContexts[index],
            }).nights[0];
          });
          const dp = property.dynamicPricing;

          return (
            <section
              key={property.id}
              className="soft-card"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
                <div>
                  <Link
                    href={`/admin/properties/${property.id}`}
                    className="font-heading text-lg text-primary hover:text-primary"
                  >
                    {property.name}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    Base rate {formatINR(Number(property.basePrice))} / night
                    {dp?.isEnabled && (
                      <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
                        Dynamic pricing on
                      </span>
                    )}
                  </p>
                </div>
              </div>

              <div className="grid gap-5 p-5 lg:grid-cols-2">
                <div>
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
                  <DailyRateEditor
                    propertyId={property.id}
                    overrides={property.dailyRates.map((o) => ({
                      date: o.date.toISOString().slice(0, 10),
                      price: Number(o.price),
                    }))}
                  />
                  <DynamicPricingEditor
                    propertyId={property.id}
                    basePrice={Number(property.basePrice)}
                    initial={toEditorSettings(dp)}
                  />
                </div>

                <div>
                  <h3 className="text-[0.6875rem] font-semibold tracking-wide text-muted-foreground uppercase">
                    Next {PREVIEW_NIGHTS} nights
                  </h3>
                  <NightPriceList nights={previewNights} />
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </AdminPage>
  );
}
