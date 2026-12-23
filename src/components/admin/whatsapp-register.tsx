"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * One-time step: registers the team WhatsApp number with Meta using a PIN the
 * owner picks. The PIN goes straight to the site's server and on to Meta; it
 * isn't stored or shown again.
 */
export function WhatsAppRegister() {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function register(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!/^\d{6}$/.test(pin)) return setError("Enter exactly 6 digits.");
    setBusy(true);
    try {
      const res = await fetch("/api/admin/integrations/whatsapp/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Meta didn't accept it.");
      setDone(true);
      toast.success("WhatsApp number registered");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Meta didn't accept it.");
    } finally {
      setPin("");
      setBusy(false);
    }
  }

  if (done) {
    return <p className="text-sm text-foreground">The number is registered and can send messages now.</p>;
  }

  return (
    <form onSubmit={register} className="space-y-2">
      <p className="text-xs text-muted-foreground">
        Do this once. Pick a 6-digit PIN and keep it somewhere safe: it also becomes the number&apos;s two-step
        verification PIN, and Meta asks for it if the number is ever moved.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
          placeholder="6-digit PIN"
          aria-label="6-digit PIN"
          className="w-40 tracking-widest"
        />
        <Button type="submit" disabled={busy || pin.length !== 6}>
          {busy && <Loader2 className="animate-spin" />}
          Register number
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </form>
  );
}
