"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/**
 * Asks Meta to send the team WhatsApp account's incoming messages to the
 * site. Safe to press again; Meta keeps one subscription per app.
 */
export function WhatsAppSubscribe() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function subscribe() {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/admin/integrations/whatsapp/subscribe", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Meta didn't accept it.");
      setDone(true);
      toast.success("Incoming WhatsApp messages turned on");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Meta didn't accept it.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        Lets the team&apos;s messages to the bot reach the site, so the assistant can answer them.
      </p>
      {done ? (
        <p className="text-sm text-foreground">Incoming messages are on. Send the bot a message to check.</p>
      ) : (
        <Button type="button" onClick={subscribe} disabled={busy}>
          {busy && <Loader2 className="animate-spin" />}
          Turn on incoming messages
        </Button>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
