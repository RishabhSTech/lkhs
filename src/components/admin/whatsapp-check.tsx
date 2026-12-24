"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function todayInIndia(): string {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

type Status = {
  number: { status?: string; verifiedName?: string; nameStatus?: string; qualityRating?: string; platformType?: string } | null;
  numberError?: string;
  subscribedApps: { id?: string; name?: string }[] | null;
  subscribedAppsError?: string;
};

/** Owner tools to see how Meta sees the bot, and to send yourself one test message. */
export function WhatsAppCheck() {
  const [busy, setBusy] = useState<"check" | "test" | "plan" | null>(null);
  const [day, setDay] = useState(todayInIndia);
  const [status, setStatus] = useState<Status | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function check() {
    setBusy("check");
    setError(null);
    try {
      const res = await fetch("/api/admin/integrations/whatsapp/status");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Couldn't reach Meta.");
      setStatus(data as Status);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't reach Meta.");
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    setBusy("test");
    setError(null);
    setNote(null);
    try {
      const res = await fetch("/api/admin/integrations/whatsapp/test-message", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Meta refused it.");
      setNote(data.status === "SENT" ? "Sent. It should arrive on your WhatsApp in a few seconds." : `Result: ${data.status}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Meta refused it.");
    } finally {
      setBusy(null);
    }
  }

  async function sendPlan() {
    setBusy("plan");
    setError(null);
    setNote(null);
    try {
      const res = await fetch("/api/admin/integrations/whatsapp/day-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ day }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Meta refused it.");
      setNote(data.status === "SENT" ? `The plan for ${data.day} is on its way to your WhatsApp.` : `Result: ${data.status}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Meta refused it.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={check} disabled={busy !== null}>
          {busy === "check" && <Loader2 className="animate-spin" />}
          Check connection
        </Button>
        <Button type="button" variant="outline" onClick={test} disabled={busy !== null}>
          {busy === "test" && <Loader2 className="animate-spin" />}
          Send me a test message
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="date"
          aria-label="Day of the plan"
          className="w-40"
          value={day}
          onChange={(e) => setDay(e.target.value)}
        />
        <Button type="button" variant="outline" onClick={sendPlan} disabled={busy !== null || !day}>
          {busy === "plan" && <Loader2 className="animate-spin" />}
          Send me this day&apos;s plan
        </Button>
      </div>
      <Link href="/admin/settings/whatsapp-messages" className="inline-block text-sm font-medium text-primary underline-offset-4 hover:underline">
        See every message the bot sends, as it looks on WhatsApp
      </Link>
      {status && (
        <ul className="space-y-1 text-xs text-muted-foreground">
          <li>
            Number:{" "}
            {status.number
              ? [status.number.verifiedName, status.number.status, status.number.platformType, status.number.nameStatus && `name ${status.number.nameStatus}`, status.number.qualityRating && `quality ${status.number.qualityRating}`]
                  .filter(Boolean)
                  .join(" · ")
              : status.numberError}
          </li>
          <li>
            Apps getting incoming messages:{" "}
            {status.subscribedApps
              ? status.subscribedApps.length
                ? status.subscribedApps.map((a) => a.name ?? a.id).join(", ")
                : "none"
              : status.subscribedAppsError}
          </li>
        </ul>
      )}
      {note && <p className="text-xs text-foreground">{note}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
