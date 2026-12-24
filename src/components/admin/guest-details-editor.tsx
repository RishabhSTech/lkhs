"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { GUEST_DETAIL_FIELDS, type GuestDetailKind } from "@/lib/property/guest-details";

const LONG: GuestDetailKind[] = ["GOOD_TO_KNOW", "LOCAL_TIPS"];

/** The home's details for the automatic guest WhatsApp messages: map link, Wi-Fi, house code, host and tips. */
export function GuestDetailsEditor({
  propertyId,
  initial,
}: {
  propertyId: string;
  initial: Partial<Record<GuestDetailKind, string>>;
}) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(GUEST_DETAIL_FIELDS.map((f) => [f.kind, initial[f.kind] ?? ""])),
  );
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/properties/${propertyId}/guest-details`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Couldn't save.");
      toast.success(data.changed?.length ? `Saved: ${data.changed.join(", ")}` : "Nothing changed.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {GUEST_DETAIL_FIELDS.map((f) => {
          const id = `guest-detail-${f.kind}`;
          const long = LONG.includes(f.kind);
          return (
            <div key={f.kind} className={long ? "space-y-1.5 sm:col-span-2" : "space-y-1.5"}>
              <Label htmlFor={id}>{f.label}</Label>
              {long ? (
                <Textarea
                  id={id}
                  rows={3}
                  maxLength={f.max}
                  value={values[f.kind]}
                  onChange={(e) => setValues((v) => ({ ...v, [f.kind]: e.target.value }))}
                />
              ) : (
                <div className="flex gap-1.5">
                  <Input
                    id={id}
                    type={f.secret && !shown[f.kind] ? "password" : "text"}
                    autoComplete="off"
                    maxLength={f.max}
                    value={values[f.kind]}
                    onChange={(e) => setValues((v) => ({ ...v, [f.kind]: e.target.value }))}
                  />
                  {f.secret && (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label={shown[f.kind] ? `Hide ${f.label}` : `Show ${f.label}`}
                      onClick={() => setShown((s) => ({ ...s, [f.kind]: !s[f.kind] }))}
                    >
                      {shown[f.kind] ? <EyeOff /> : <Eye />}
                    </Button>
                  )}
                </div>
              )}
              <p className="text-xs text-muted-foreground">{f.hint}</p>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={save} disabled={saving}>
          {saving && <Loader2 className="animate-spin" />}
          Save details
        </Button>
        <Link
          href={`/admin/settings/whatsapp-messages?home=${propertyId}`}
          className="text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          See the messages with these details
        </Link>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
