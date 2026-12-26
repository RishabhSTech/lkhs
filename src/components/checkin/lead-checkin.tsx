"use client";

import { useState } from "react";
import { CheckCircle2, Pencil, Plus, Trash2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ID_TYPE_LABELS, maskIdNumber, type GovtIdType } from "@/lib/checkin/id-numbers";
import type { GuestSummary } from "@/lib/checkin/guest-summary";
import { IdPhotoCard, PhotoOnlyUpload, type IdDetails } from "./id-photo-card";
import { sendJson } from "./id-photo-client";
import { ShareLinkBox } from "./share-link-box";

type Lead = { name: string; idType: GovtIdType | null; maskedIdNumber: string; hasPhoto: boolean; done: boolean };

/**
 * The page behind /checkin/<booking code>. The lead guest fills in their own
 * details once; everyone else in the party is one photo each, added here or
 * from their own phone through the share link. Each person saves on their
 * own, so nothing is lost if the lead stops halfway.
 */
export function LeadCheckin({
  code,
  adults,
  childCount,
  arriveBy,
  propertyName,
  shareUrl,
  initialLead,
  initialOthers,
}: {
  code: string;
  adults: number;
  childCount: number;
  arriveBy: string;
  propertyName: string;
  shareUrl: string;
  initialLead: Lead;
  initialOthers: GuestSummary[];
}) {
  const [lead, setLead] = useState(initialLead);
  const [editingLead, setEditingLead] = useState(!initialLead.done);
  const [others, setOthers] = useState(initialOthers);
  const [adding, setAdding] = useState(false);
  const [fixingId, setFixingId] = useState<string | null>(null);

  const othersNeeded = Math.max(0, adults - 1);
  const othersLeft = Math.max(0, othersNeeded - others.length);
  const done = (lead.done ? 1 : 0) + Math.min(others.length, othersNeeded);
  const complete = done >= adults;
  const base = `/api/checkin/${encodeURIComponent(code)}`;

  async function saveLead(details: IdDetails) {
    await sendJson(`${base}/lead`, "PUT", details);
    setLead({
      name: details.name,
      idType: details.idType,
      maskedIdNumber: details.idNumber ? maskIdNumber(details.idNumber) : lead.maskedIdNumber,
      hasPhoto: lead.hasPhoto || Boolean(details.idDocumentKey),
      done: true,
    });
    setEditingLead(false);
    toast.success("Your details are saved.");
  }

  async function addGuest(idDocumentKey: string) {
    const data = await sendJson(`${base}/guests`, "POST", { idDocumentKey });
    setOthers((prev) => [...prev, data.guest as GuestSummary]);
    setAdding(false);
    toast.success("ID photo added.");
  }

  async function replacePhoto(id: string, idDocumentKey: string) {
    const data = await sendJson(`${base}/guests/${id}`, "PATCH", { idDocumentKey });
    setOthers((prev) => prev.map((g) => (g.id === id ? (data.guest as GuestSummary) : g)));
    setFixingId(null);
    toast.success("Photo replaced.");
  }

  async function removeGuest(guest: GuestSummary) {
    if (!window.confirm(`Remove ${guest.name} from this check-in?`)) return;
    try {
      await sendJson(`${base}/guests/${guest.id}`, "DELETE", undefined);
      setOthers((prev) => prev.filter((g) => g.id !== guest.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't remove that guest.");
    }
  }

  return (
    <div className="space-y-6">
      <ProgressHeader done={done} total={adults} childCount={childCount} arriveBy={arriveBy} complete={complete} />

      <section className="space-y-3">
        <h2 className="font-heading text-xl text-foreground">1. Your details</h2>
        {editingLead ? (
          <IdPhotoCard
            checkinRef={code}
            title="Lead guest (you)"
            hint="Your name and ID as on the ID. A photo of it helps too."
            initial={lead.done ? { name: lead.name, idType: lead.idType } : undefined}
            prefillName={lead.name}
            keepNumberHint={lead.done ? lead.maskedIdNumber : undefined}
            submitLabel="Save my details"
            onSubmit={saveLead}
            onCancel={lead.done ? () => setEditingLead(false) : undefined}
          />
        ) : (
          <GuestRow guest={{ ...lead, id: "lead" }} label="You" onFix={() => setEditingLead(true)} />
        )}
      </section>

      {othersNeeded > 0 && (
        <section className="space-y-3">
          <h2 className="font-heading text-xl text-foreground">
            2. The rest of your group{" "}
            <span className="text-base text-muted-foreground">
              ({others.length} of {othersNeeded} added)
            </span>
          </h2>
          <p className="text-sm text-muted-foreground">
            Just a photo of each adult&apos;s ID, no typing. Add them here, or send the link below so each person adds
            their own photo.
          </p>

          {othersLeft > 0 && <ShareLinkBox shareUrl={shareUrl} propertyName={propertyName} othersLeft={othersLeft} />}

          <div className="space-y-2">
            {others.map((guest) =>
              fixingId === guest.id ? (
                <PhotoOnlyUpload
                  key={guest.id}
                  checkinRef={code}
                  title={`New photo for ${guest.name}`}
                  label="Take or upload the new photo"
                  onUploaded={(key) => replacePhoto(guest.id, key)}
                  onCancel={() => setFixingId(null)}
                />
              ) : (
                <GuestRow key={guest.id} guest={guest} onFix={() => setFixingId(guest.id)} onRemove={() => removeGuest(guest)} />
              ),
            )}
          </div>

          {othersLeft > 0 &&
            (adding ? (
              <PhotoOnlyUpload
                checkinRef={code}
                title={`Guest ${others.length + 2} of ${adults}`}
                onUploaded={addGuest}
                onCancel={() => setAdding(false)}
              />
            ) : (
              <Button type="button" variant="outline" size="lg" className="w-full" onClick={() => setAdding(true)}>
                <Plus /> Add another adult&apos;s ID photo ({othersLeft} to go)
              </Button>
            ))}
        </section>
      )}
    </div>
  );
}

export function ProgressHeader({
  done,
  total,
  childCount,
  arriveBy,
  complete,
}: {
  done: number;
  total: number;
  childCount: number;
  arriveBy: string;
  complete: boolean;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      {complete ? (
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-brand-mist" />
          <div>
            <p className="font-heading text-lg text-foreground">You&apos;re all checked in.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              IDs are on file for all {total} {total === 1 ? "adult" : "adults"}. Nothing else to do before {arriveBy}.
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-baseline justify-between gap-3">
            <p className="font-medium text-foreground">
              {done} of {total} {total === 1 ? "adult" : "adults"} checked in
            </p>
            <p className="text-xs text-muted-foreground">Before {arriveBy}</p>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-brand-blue transition-all" style={{ width: `${(done / total) * 100}%` }} />
          </div>
        </>
      )}
      {childCount > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Plus {childCount} {childCount === 1 ? "child" : "children"}: no ID needed for them.
        </p>
      )}
    </div>
  );
}

function GuestRow({
  guest,
  label,
  onFix,
  onRemove,
}: {
  guest: { id: string; name: string; idType: GovtIdType | null; maskedIdNumber: string; hasPhoto: boolean; photoOnly?: boolean };
  label?: string;
  onFix: () => void;
  onRemove?: () => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
      <UserRound className="size-5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-foreground">
          {guest.name}
          {label && <span className="ml-1.5 text-xs font-normal text-muted-foreground">({label})</span>}
        </p>
        <p className="text-xs text-muted-foreground">
          {guest.photoOnly ? (
            "ID photo added"
          ) : (
            <>
              {guest.idType ? ID_TYPE_LABELS[guest.idType] : "ID"} {guest.maskedIdNumber}
              {guest.hasPhoto ? " · photo attached" : ""}
            </>
          )}
        </p>
      </div>
      <CheckCircle2 className="size-4 shrink-0 text-brand-mist" />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={guest.photoOnly ? `Replace ${guest.name}'s photo` : `Fix ${guest.name}`}
        onClick={onFix}
      >
        <Pencil />
      </Button>
      {onRemove && (
        <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${guest.name}`} onClick={onRemove}>
          <Trash2 />
        </Button>
      )}
    </div>
  );
}
