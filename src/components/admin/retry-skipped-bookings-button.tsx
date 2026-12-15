"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/**
 * Sends booking emails the import set aside ("Needs review") through again -
 * for after a property was added, activated or renamed so they can match.
 */
export function RetrySkippedBookingsButton({ count }: { count: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function retry() {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/integrations/mailbox/retry-skipped", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "Could not retry.");
      toast.success(`Retrying ${data.count} booking email${data.count === 1 ? "" : "s"}`, {
        description: "Refresh in a minute to see which became bookings.",
      });
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not retry.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="outline" size="sm" onClick={retry} disabled={busy}>
      {busy ? <Loader2 className="animate-spin" /> : <RotateCcw />}
      Retry {count} skipped booking{count === 1 ? "" : "s"}
    </Button>
  );
}
