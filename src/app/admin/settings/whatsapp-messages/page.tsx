import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AdminPage, PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { WhatsAppBubble } from "@/components/admin/whatsapp-bubble";
import { WhatsAppPreviewControls } from "@/components/admin/whatsapp-preview-controls";
import { requirePortfolioAccess } from "@/lib/auth/guards";
import { SETTINGS_ROLES } from "@/lib/auth/roles";
import { loadMessagePreviews } from "@/lib/whatsapp/previews";
import { statusWords, type MessagePreview } from "@/lib/whatsapp/preview-format";

export const dynamic = "force-dynamic";

const STATUS_STYLES: Record<string, string> = {
  APPROVED: "border-chart-1/25 bg-chart-1/10 text-chart-1",
  PENDING: "border-chart-4/25 bg-chart-4/10 text-chart-4",
  NEW_WORDING: "border-chart-2/25 bg-chart-2/10 text-chart-2",
  REJECTED: "border-destructive/25 bg-destructive/10 text-destructive",
  MISSING: "border-destructive/25 bg-destructive/10 text-destructive",
};

const EDIT_HINTS: Record<MessagePreview["editIn"], string> = {
  "WhatsApp Manager": "Words are changed in Meta's WhatsApp Manager (a change goes back to Meta for review)",
  "Home details": "Uses the home's details from its Guest WhatsApp tab",
  "Site code": "Words live in the site; ask Claude to change them",
};

function PreviewRow({ preview }: { preview: MessagePreview }) {
  return (
    <li className="grid gap-4 p-5 md:grid-cols-[1fr_360px]">
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-foreground">{preview.title}</h3>
          {preview.status && (
            <Badge variant="outline" className={STATUS_STYLES[preview.status.toUpperCase()] ?? ""}>
              {statusWords(preview.status)}
            </Badge>
          )}
        </div>
        <p className="text-xs text-muted-foreground">Sent: {preview.when}</p>
        <p className="text-xs text-muted-foreground">{EDIT_HINTS[preview.editIn]}</p>
        {preview.templateName && <p className="font-mono text-[11px] text-muted-foreground">{preview.templateName}</p>}
        {preview.status === "NEW_WORDING" && (
          <p className="text-xs text-muted-foreground">This wording is ready to submit to Meta. Guests get it once Meta approves it.</p>
        )}
      </div>
      <div className="space-y-2">
        <WhatsAppBubble preview={preview} />
        {preview.live && (
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">
              What Meta has now ({statusWords(preview.live.status ?? "")}), which guests get until the new wording is approved
            </summary>
            <div className="mt-2">
              <WhatsAppBubble preview={preview.live} />
            </div>
          </details>
        )}
      </div>
    </li>
  );
}

export default async function WhatsAppMessagesPage({ searchParams }: { searchParams: Promise<{ home?: string }> }) {
  await requirePortfolioAccess(SETTINGS_ROLES);
  const { home } = await searchParams;
  const page = await loadMessagePreviews(home ?? null);
  const guest = page.previews.filter((p) => p.audience === "guest");
  const team = page.previews.filter((p) => p.audience === "team");

  return (
    <AdminPage>
      <Link
        href="/admin/settings"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Settings
      </Link>

      <div className="mt-4">
        <PageHeader
          title="WhatsApp messages"
          description={`Every message the Lime Kraft Stays number sends, as it looks on WhatsApp. Filled in for ${page.homeName ?? "a home"} and a sample guest, ${page.sample.guestName}; the 8 AM and 9 PM messages use real bookings.`}
        />
      </div>

      <div className="mt-5 space-y-3">
        <WhatsAppPreviewControls homes={page.homes} homeId={page.homeId} />
        {!page.templatesRead && (
          <p className="text-xs text-destructive">
            Couldn&apos;t read the templates from Meta just now, so the four guest journey messages show as missing. Reload to try again.
          </p>
        )}
        {page.missingPieces.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {page.homeName} has no {page.missingPieces.join(", ").toLowerCase()} yet, so those messages use a fallback line. Fill them in on{" "}
            <Link href={`/admin/properties/${page.homeId}`} className="font-medium text-primary underline-offset-4 hover:underline">
              the home&apos;s Guest WhatsApp tab
            </Link>
            .
          </p>
        )}
      </div>

      <section className="soft-card mt-6">
        <div className="border-b border-border p-5">
          <h2 className="text-sm font-semibold text-foreground">What guests get ({guest.length})</h2>
        </div>
        <ul className="divide-y divide-border">
          {guest.map((p) => (
            <PreviewRow key={p.id} preview={p} />
          ))}
        </ul>
      </section>

      <section className="soft-card mt-6">
        <div className="border-b border-border p-5">
          <h2 className="text-sm font-semibold text-foreground">What the team gets ({team.length})</h2>
        </div>
        <ul className="divide-y divide-border">
          {team.map((p) => (
            <PreviewRow key={p.id} preview={p} />
          ))}
        </ul>
      </section>
    </AdminPage>
  );
}
