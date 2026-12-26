"use client";

import { useRef, useState } from "react";
import { AlertCircle, Camera, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { GOVT_ID_TYPES, ID_TYPE_LABELS, type GovtIdType } from "@/lib/checkin/id-numbers";
import { uploadIdPhoto } from "./id-photo-client";

export type IdDetails = { name: string; idType: GovtIdType; idNumber: string; idDocumentKey?: string };


/**
 * The lead guest's own details: name, ID type and number, plus an optional
 * photo of the ID. Everyone else in the party only uploads a photo (see
 * PhotoOnlyUpload).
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
  /** A name to start from, such as the name on the booking. */
  prefillName?: string;
  /** e.g. "•••• 1234": shown when a blank number keeps the saved one. */
  keepNumberHint?: string;
  submitLabel?: string;
  onSubmit: (details: IdDetails) => Promise<void>;
  onCancel?: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [name, setName] = useState(initial?.name ?? prefillName ?? "");
  const [idType, setIdType] = useState<GovtIdType | null>(initial?.idType ?? null);
  const [idNumber, setIdNumber] = useState("");
  const [photoKey, setPhotoKey] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      setPhotoKey(await uploadIdPhoto(checkinRef, file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "The photo didn't upload.");
    } finally {
      setUploading(false);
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

      <form onSubmit={save} className="mt-4 space-y-4">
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
            <Button type="submit" disabled={saving || uploading}>
              {saving && <Loader2 className="animate-spin" />}
              {submitLabel}
            </Button>
            <Button type="button" variant="outline" disabled={saving || uploading} onClick={() => fileInput.current?.click()}>
              {uploading ? <Loader2 className="animate-spin" /> : photoKey ? <RotateCcw /> : <Camera />}
              {photoKey ? "Retake photo" : "Add a photo of your ID"}
            </Button>
            {photoKey && <span className="text-xs text-brand-mist">Photo attached</span>}
          </div>
        </form>

    </div>
  );
}

/**
 * Everyone but the lead: one button, one photo, saved as soon as it's in.
 * Nothing to type and nothing read from the photo.
 */
export function PhotoOnlyUpload({
  checkinRef,
  title,
  hint,
  label = "Take or upload a photo of the ID",
  onUploaded,
  onCancel,
}: {
  checkinRef: string;
  title: string;
  hint?: string;
  label?: string;
  onUploaded: (key: string) => Promise<void>;
  onCancel?: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const key = await uploadIdPhoto(checkinRef, file);
      await onUploaded(key);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The photo didn't upload. Please try again.");
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[0.6875rem] font-semibold tracking-[0.1em] text-muted-foreground uppercase">{title}</h3>
          {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
        </div>
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        )}
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
        className="hidden"
        onChange={(e) => handleFile(e.target.files?.[0])}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => fileInput.current?.click()}
        className="mt-4 flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-border px-4 py-8 text-center transition-colors hover:border-brand-blue/50 hover:bg-muted/40 disabled:opacity-60"
      >
        {busy ? <Loader2 className="size-7 animate-spin text-brand-blue" /> : <Camera className="size-7 text-brand-blue" />}
        <span className="font-medium text-foreground">{busy ? "Uploading..." : label}</span>
        <span className="text-xs text-muted-foreground">Aadhaar, Passport, Driving Licence or Voter ID. Make sure the name and number are clear.</span>
      </button>
      {error && (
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
