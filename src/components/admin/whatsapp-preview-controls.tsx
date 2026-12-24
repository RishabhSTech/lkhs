"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Pick which home the previews are filled in for, and send them all to your own WhatsApp. */
export function WhatsAppPreviewControls({ homes, homeId }: { homes: { id: string; name: string }[]; homeId: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setNote(null);
    setError(null);
    try {
      const res = await fetch("/api/admin/integrations/whatsapp/previews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ home: homeId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Meta refused it.");
      setNote(`Sent all ${data.sent} to your WhatsApp. Tap any button there to see what the guest gets next.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Meta refused it.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm text-muted-foreground" htmlFor="preview-home">
          Fill in for
        </label>
        <select
          id="preview-home"
          className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          value={homeId ?? ""}
          onChange={(e) => router.push(`/admin/settings/whatsapp-messages?home=${encodeURIComponent(e.target.value)}`)}
        >
          {homes.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </select>
        <Button type="button" onClick={send} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Send />}
          Send all to my WhatsApp
        </Button>
      </div>
      {note && <p className="text-xs text-foreground">{note}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
