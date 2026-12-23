"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/**
 * Deletes a guest profile. Guests with bookings can't be deleted (the server
 * refuses too), so the button says why instead of offering it.
 */
export function DeleteGuestButton({
  guestId,
  name,
  bookings,
}: {
  guestId: string;
  name: string;
  bookings: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  const blocked = bookings > 0;

  async function remove() {
    if (blocked) {
      toast.error(
        `${name} has ${bookings} booking${bookings === 1 ? "" : "s"}, so the profile can't be deleted. Delete the cancelled bookings first.`,
      );
      return;
    }
    if (!window.confirm(`Delete ${name}'s guest profile? This can't be undone.`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/guests/${guestId}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not delete the guest.");
      toast.success("Guest deleted");
      startTransition(() => router.refresh());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete the guest.");
    } finally {
      setBusy(false);
    }
  }

  const working = busy || pending;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={remove}
      disabled={working}
      aria-label={blocked ? `${name} has bookings and can't be deleted` : `Delete ${name}`}
      title={blocked ? "Has bookings, can't be deleted" : "Delete guest"}
      className={blocked ? "text-muted-foreground/40" : "text-muted-foreground hover:text-destructive"}
    >
      {working ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
    </Button>
  );
}
