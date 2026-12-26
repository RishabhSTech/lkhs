"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, RotateCcw, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { GuestSummary } from "@/lib/checkin/guest-summary";
import { PhotoOnlyUpload } from "./id-photo-card";
import { sendJson } from "./id-photo-client";
import { ProgressHeader } from "./lead-checkin";

type Mine = { guest: GuestSummary; editToken: string };

/**
 * The page behind the share link. One person uploads a photo of their ID and
 * that's it. They see how many of the group are done, never who or what.
 * What they added is remembered on this phone only, so they can swap a
 * blurry photo for a better one.
 */
export function GuestSelfCheckin({
  token,
  adults,
  childCount,
  arriveBy,
  initialDone,
}: {
  token: string;
  adults: number;
  childCount: number;
  arriveBy: string;
  initialDone: number;
}) {
  const storageKey = `lk-checkin:${token.split(".")[0]}`;
  const [done, setDone] = useState(initialDone);
  const [mine, setMine] = useState<Mine[]>([]);
  const [adding, setAdding] = useState(initialDone < adults);
  const [replacing, setReplacing] = useState<string | null>(null);
  const base = `/api/checkin/${encodeURIComponent(token)}`;

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "[]") as Mine[];
      if (Array.isArray(saved) && saved.length) {
        setMine(saved);
        setAdding(false);
      }
    } catch {
      // Nothing saved on this phone.
    }
  }, [storageKey]);

  function remember(next: Mine[]) {
    setMine(next);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Private browsing: they just can't replace it later from this phone.
    }
  }

  async function add(idDocumentKey: string) {
    const data = await sendJson(`${base}/guests`, "POST", { idDocumentKey });
    remember([...mine, { guest: data.guest as GuestSummary, editToken: data.editToken as string }]);
    setDone((d) => Math.min(adults, d + 1));
    setAdding(false);
  }

  async function replace(entry: Mine, idDocumentKey: string) {
    const data = await sendJson(
      `${base}/guests/${entry.guest.id}`,
      "PATCH",
      { idDocumentKey },
      { "x-checkin-edit-token": entry.editToken },
    );
    remember(mine.map((m) => (m.guest.id === entry.guest.id ? { ...m, guest: data.guest as GuestSummary } : m)));
    setReplacing(null);
  }

  const full = done >= adults;

  return (
    <div className="space-y-6">
      <ProgressHeader done={done} total={adults} childCount={childCount} arriveBy={arriveBy} complete={full} />

      {mine.map((entry, index) =>
        replacing === entry.guest.id ? (
          <PhotoOnlyUpload
            key={entry.guest.id}
            checkinRef={token}
            title="New photo"
            label="Take or upload the new photo"
            onUploaded={(key) => replace(entry, key)}
            onCancel={() => setReplacing(null)}
          />
        ) : (
          <div key={entry.guest.id} className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
            <CheckCircle2 className="size-5 shrink-0 text-brand-mist" />
            <p className="min-w-0 flex-1 font-medium text-foreground">
              {index === 0 ? "Thanks, your ID photo is in." : "ID photo added from this phone."}
            </p>
            <Button type="button" variant="ghost" size="sm" onClick={() => setReplacing(entry.guest.id)}>
              <RotateCcw /> Replace
            </Button>
          </div>
        ),
      )}

      {!full &&
        (adding ? (
          <PhotoOnlyUpload
            checkinRef={token}
            title={mine.length ? "Someone else on this phone" : "Your ID"}
            hint="Just a clear photo of your ID. Nothing to type."
            onUploaded={add}
          />
        ) : (
          <Button type="button" variant="outline" size="lg" className="w-full" onClick={() => setAdding(true)}>
            <UserPlus /> Add someone else from this phone
          </Button>
        ))}

      <p className="text-center text-xs leading-relaxed text-muted-foreground">
        Lime Kraft Stays keeps your ID privately, for the guest register that Indian homestay rules require. Nobody else in
        your group can see it.
      </p>
    </div>
  );
}
