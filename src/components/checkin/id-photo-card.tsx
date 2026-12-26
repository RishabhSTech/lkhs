"use client";

import { useRef, useState } from "react";
import { AlertCircle, Camera, Loader2, RotateCcw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { GOVT_ID_TYPES, ID_TYPE_LABELS, type GovtIdType } from "@/lib/checkin/id-numbers";
import { readIdPhoto, uploadIdPhoto } from "./id-photo-client";

export type IdDetails = { name: string; idType: GovtIdType; idNumber: string; idDocumentKey?: string };

type Stage = "pick" | "working" | "confirm";

/**
 * One person's ID: snap a photo, the site reads the name and number off it,
 * the person checks them and taps Save. Typing is the fallback, never the
 * first ask. Used for the lead's own ID, for each extra adult on the lead's
 * page, and on the share link.
 */
export function IdPhotoCard({
  checkinRef,
  title,
  hint,
  initial,
  prefillName,
  keepNumberHint,
  submitLabel = "Save",
  onSubmit,
  onCancel,
}: {
  checkinRef: string;
  title: string;
  hint?: string;
  /** Prefill when fixing a saved entry; the number is never sent back to the page. */
  initial?: { name: string; idType: GovtIdType | null };
  /** A name to start from (the booking name) without skipping the photo. */
  prefillName?: string;
  /** e.g. "•••• 1234": shown when a blank number keeps the saved one. */
  keepNumberHint?: string;
  submitLabel?: string;
  onSubmit: (details: IdDetails) => Promise<void>;
  onCancel?: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<Stage>(initial ? "confirm" : "pick");
  const [readOk, setReadOk] = useState<boolean | null>(null);
  const [name, setName] = useState(initial?.name ?? prefillName ?? "");
  const [idType, setIdType] = useState<GovtIdType | null>(initial?.idType ?? null);
  const [idNumber, setIdNumber] = useState("");
  const [photoKey, setPhotoKey] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setStage("working");
    try {
      const key = await uploadIdPhoto(checkinRef, file);
      setPhotoKey(key);
      const reading = await readIdPhoto(checkinRef, key);
      if (reading) {
        if (reading.name) setName(reading.name);
        if (reading.idType) setIdType(reading.idType);
        if (reading.idNumber) setIdNumber(reading.idNumber);
      }
      setReadOk(Boolean(reading && reading.name && reading.idNumber));
      setStage("confirm");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The photo didn't upload.");
      setStage(initial ? "confirm" : "pick");
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) return setError("Enter the full name as on the ID.");
    if (!idType) return setError("Pick the ID type.");
    if (!idNumber.trim() && !keepNumberHint) return setError("Enter the ID number.");
    setSaving(true);
    try {
      await onSubmit({ name: name.trim(), idType, idNumber: idNumber.trim(), idDocumentKey: photoKey });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const picker = (
    <input
      ref={fileInput}
      type="file"
      accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
      className="hidden"
      onChange={(e) => handleFile(e.target.files?.[0])}
    />
  );

  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[0.6875rem] font-semibold tracking-[0.1em] text-muted-foreground uppercase">{title}</h3>
          {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
        </div>
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      {picker}

      {stage === "pick" && (
        <div className="mt-4 space-y-3">
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-border px-4 py-8 text-center transition-colors hover:border-brand-blue/50 hover:bg-muted/40"
          >
            <Camera className="size-7 text-brand-blue" />
            <span className="font-medium text-foreground">Take or upload a photo of the ID</span>
            <span className="text-xs text-muted-foreground">
              Aadhaar, Passport, Driving Licence or Voter ID. We fill in the name and number for you.
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setReadOk(null);
              setStage("confirm");
            }}
            className="text-xs text-muted-foreground underline underline-offset-2"
          >
            Type the details instead
          </button>
        </div>
      )}

      {stage === "working" && (
        <p className="mt-6 mb-2 flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Reading the ID...
        </p>
      )}

      {stage === "confirm" && (
        <form onSubmit={save} className="mt-4 space-y-4">
          {readOk === true && (
            <p className="flex items-center gap-2 rounded-lg bg-brand-mist/10 px-3 py-2 text-sm text-foreground">
              <Sparkles className="size-4 shrink-0 text-brand-mist" /> Filled in from the photo. Check it matches the ID.
            </p>
          )}
          {readOk === false && (
            <p className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
              We couldn&apos;t read everything from the photo. Please fill in what&apos;s missing.
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label className="mb-1.5 text-xs font-medium text-muted-foreground">Full name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="As on the ID" autoComplete="off" />
            </div>
            <div>
              <Label className="mb-1.5 text-xs font-medium text-muted-foreground">ID type</Label>
              <Select value={idType ?? undefined} onValueChange={(value) => setIdType(value as GovtIdType)}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select ID type" />
                </SelectTrigger>
                <SelectContent>
                  {GOVT_ID_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {ID_TYPE_LABELS[type]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 text-xs font-medium text-muted-foreground">ID number</Label>
              <Input
                value={idNumber}
                onChange={(e) => setIdNumber(e.target.value)}
                placeholder={keepNumberHint ? `Keep ${keepNumberHint}` : "e.g. 1234 5678 9012"}
                autoComplete="off"
                inputMode={idType === "AADHAAR" ? "numeric" : "text"}
              />
            </div>
          </div>

          {error && <ErrorLine message={error} />}

          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="animate-spin" />}
              {submitLabel}
            </Button>
            <Button type="button" variant="outline" disabled={saving} onClick={() => fileInput.current?.click()}>
              <RotateCcw /> {photoKey ? "Retake photo" : "Add a photo"}
            </Button>
            {photoKey && <span className="text-xs text-brand-mist">Photo attached</span>}
          </div>
        </form>
      )}

      {stage === "pick" && error && (
        <div className="mt-3">
          <ErrorLine message={error} />
        </div>
      )}
    </div>
  );
}

export function ErrorLine({ message }: { message: string }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/8 p-3 text-sm text-destructive">
      <AlertCircle className="mt-0.5 size-4 shrink-0" />
      {message}
    </p>
  );
}
