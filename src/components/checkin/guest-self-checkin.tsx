"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Pencil, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ID_TYPE_LABELS } from "@/lib/checkin/id-numbers";
import type { GuestSummary } from "@/lib/checkin/guest-summary";
import { IdPhotoCard, type IdDetails } from "./id-photo-card";
import { sendJson } from "./id-photo-client";
import { ProgressHeader } from "./lead-checkin";

type Mine = { guest: GuestSummary; editToken: string };

/**
 * The page behind the share link. One person adds their own ID with a photo
 * and a tap. They see how many of the group are done, never who or what.
 * What they added is remembered on this phone only, so they can fix a typo.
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
  const [fixing, setFixing] = useState<string | null>(null);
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
      // Private browsing: they just can't fix it later from this phone.
    }
  }

  async function add(details: IdDetails) {
    const data = await sendJson(`${base}/guests`, "POST", details);
    remember([...mine, { guest: data.guest as GuestSummary, editToken: data.editToken as string }]);
    setDone((d) => Math.min(adults, d + 1));
    setAdding(false);
  }

  async function fix(entry: Mine, details: IdDetails) {
    const data = await sendJson(`${base}/guests/${entry.guest.id}`, "PATCH", details, {
      "x-checkin-edit-token": entry.editToken,
    });
    remember(mine.map((m) => (m.guest.id === entry.guest.id ? { ...m, guest: data.guest as GuestSummary } : m)));
    setFixing(null);
  }

  const full = done >= adults;

  return (
    <div className="space-y-6">
      <ProgressHeader done={done} total={adults} childCount={childCount} arriveBy={arriveBy} complete={full} />

      {mine.map((entry) =>
        fixing === entry.guest.id ? (
          <IdPhotoCard
            key={entry.guest.id}
            checkinRef={token}
            title="Fix your details"
            initial={{ name: entry.guest.name, idType: entry.guest.idType }}
            keepNumberHint={entry.guest.maskedIdNumber}
            onSubmit={(details) => fix(entry, details)}
            onCancel={() => setFixing(null)}
          />
        ) : (
          <div key={entry.guest.id} className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
            <CheckCircle2 className="size-5 shrink-0 text-brand-mist" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-foreground">Thanks, {entry.guest.name.split(" ")[0]}. You&apos;re checked in.</p>
              <p className="text-xs text-muted-foreground">
                {entry.guest.idType ? ID_TYPE_LABELS[entry.guest.idType] : "ID"} {entry.guest.maskedIdNumber}
              </p>
            </div>
            <Button type="button" variant="ghost" size="icon" aria-label="Fix my details" onClick={() => setFixing(entry.guest.id)}>
              <Pencil />
            </Button>
          </div>
        ),
      )}

      {!full &&
        (adding ? (
          <IdPhotoCard
            checkinRef={token}
            title={mine.length ? "Someone else on this phone" : "Your ID"}
            hint="Takes a minute: snap the ID, check the name and number, tap Save."
            submitLabel="Save my ID"
            onSubmit={add}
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
