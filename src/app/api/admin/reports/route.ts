import { db } from "@/lib/db";
import { NextResponse } from "next/server";
import { buildPL, PL_TRANSACTION_SELECT } from "@/lib/finance/calculations";
import { buildPortfolioReportPdf, buildTransactionsReportPdf } from "@/lib/finance/pdf";
import { guardApi } from "@/lib/auth/guards";
import { FINANCE_ROLES } from "@/lib/auth/roles";
import { onOperatingProperty, operatingProperty } from "@/lib/property/back-office";
import { parsePeriod, periodDateFilter, periodParams } from "@/lib/finance/period";

function toCsv(rows: (string | number)[][]) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const value = String(cell);
          return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
        })
        .join(","),
    )
    .join("\n");
}

export async function GET(request: Request) {
  const auth = await guardApi(FINANCE_ROLES);
  if ("error" in auth) return auth.error;
  const { scope } = auth;
  if (scope) return NextResponse.json({ error: "Reports cover the whole portfolio." }, { status: 403 });

  const params = new URL(request.url).searchParams;
  const type = params.get("type") ?? "portfolio";
  const format = params.get("format") ?? "csv";
  const propertyId = params.get("property");
  // Same period as the screen the export was started from (defaults to this month).
  const period = parsePeriod(Object.fromEntries(params));
  const date = periodDateFilter(period);
  const suffix = Object.values(periodParams(period)).slice(1).join("_");

  if (type === "transactions") {
    const txs = await db.transaction.findMany({
      where: { ...(propertyId ? { propertyId } : {}), date, ...onOperatingProperty },
      include: {
        category: true,
        property: { select: { name: true } },
        reservation: { select: { code: true, source: true } },
      },
      orderBy: { date: "desc" },
    });

    if (format === "pdf") {
      const pdf = await buildTransactionsReportPdf(
        txs.map((t) => ({
          date: t.date.toISOString().slice(0, 10),
          property: t.property.name,
          type: t.type,
          category: t.category.name,
          description: t.description ?? "",
          status: t.status,
          amount: Number(t.amount),
        })),
        period.label,
      );
      return new NextResponse(new Uint8Array(pdf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="lime-kraft-transactions-${suffix}.pdf"`,
        },
      });
    }

    const csv = toCsv([
      ["Date", "Property", "Type", "Category", "Description", "Channel", "Status", "Amount"],
      ...txs.map((t) => [
        t.date.toISOString().slice(0, 10),
        t.property.name,
        t.type,
        t.category.name,
        t.description ?? "",
        t.reservation?.source ?? "",
        t.status,
        Number(t.amount),
      ]),
    ]);

    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="lime-kraft-transactions-${suffix}.csv"`,
      },
    });
  }

  const properties = await db.property.findMany({
    where: operatingProperty,
    include: { transactions: { where: { date }, select: PL_TRANSACTION_SELECT } },
    orderBy: { name: "asc" },
  });
  const portfolioRows = properties.map((p) => {
    const pl = buildPL(p.transactions);
    return {
      name: p.name,
      locationArea: p.locationArea,
      grossRevenue: pl.grossRevenue,
      otaFees: pl.otaFees + pl.hostTax,
      paymentFees: pl.paymentFees,
      netRevenue: pl.netRevenue,
      operatingExpenses: pl.operatingExpenses,
      netOperatingIncome: pl.netOperatingIncome,
    };
  });

  if (format === "pdf") {
    const pdf = await buildPortfolioReportPdf(portfolioRows, period.label);
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="lime-kraft-portfolio-${suffix}.pdf"`,
      },
    });
  }

  const csv = toCsv([
    ["Property", "Location", "Gross revenue", "OTA fees and tax", "Payment fees", "Net revenue", "Operating expenses", "Net operating income"],
    ...portfolioRows.map((r) => [
      r.name,
      r.locationArea,
      r.grossRevenue,
      r.otaFees,
      r.paymentFees,
      r.netRevenue,
      r.operatingExpenses,
      r.netOperatingIncome,
    ]),
  ]);

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="lime-kraft-portfolio-${suffix}.csv"`,
    },
  });
}
