"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResponsiveSheet } from "@/components/admin/responsive-sheet";
import { Field, NativeSelect, fieldControlClass } from "@/components/admin/form-fields";
import { TEMPLATE_LABELS, type TemplateKey } from "@/lib/notifications/templates";

const DEFAULT_TEMPLATE: Record<string, TemplateKey> = {
  PENDING: "BOOKING_REQUESTED",
  CONFIRMED: "BOOKING_CONFIRMED",
  CANCELLED: "BOOKING_CANCELLED",
  COMPLETED: "REVIEW_REQUEST",
};

/**
 * Manual email for one booking: the recipient starts as the booking's own
 * guest email but can be replaced with any address, and any of the guest
 * templates can be sent on demand (resend a confirmation, nudge a check-in,
 * email a direct-booking guest who never got one). The team is BCC'd.
 */
export function SendEmailDialog({
  open,
  onOpenChange,
  reservationId,
  bookingEmail,
  status,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reservationId: string;
  bookingEmail: string | null;
  status: string;
}) {
  const router = useRouter();
  const [to, setTo] = useState(bookingEmail ?? "");
  const [templateKey, setTemplateKey] = useState<TemplateKey>(DEFAULT_TEMPLATE[status] ?? "BOOKING_CONFIRMED");
  const [sending, setSending] = useState(false);

  // Re-seed whenever the dialog is reopened (possibly for another booking).
  const [seed, setSeed] = useState<string | null>(null);
  const seedKey = open ? `${reservationId}:${bookingEmail ?? ""}:${status}` : null;
  if (seedKey !== seed) {
    setSeed(seedKey);
    if (seedKey) {
      setTo(bookingEmail ?? "");
      setTemplateKey(DEFAULT_TEMPLATE[status] ?? "BOOKING_CONFIRMED");
    }
  }

  async function send() {
    setSending(true);
    try {
      const res = await fetch(`/api/admin/reservations/${reservationId}/send-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to, templateKey }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "Could not send that email.");
      toast.success("Email sent", { description: `${TEMPLATE_LABELS[templateKey]} → ${to.trim()}` });
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send that email.");
    } finally {
      setSending(false);
    }
  }

  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Send email"
      description="Send a guest email for this booking, now."
      size="sm"
      footer={
        <Button size="lg" className="w-full lg:h-10" onClick={send} disabled={sending || !to.trim()}>
          {sending ? <Loader2 className="animate-spin" /> : <Send />}
          Send email
        </Button>
      }
    >
      <div className="space-y-4">
        <Field
          label="Send to"
          required
          hint={
            bookingEmail && to.trim() !== bookingEmail ? (
              <button type="button" className="underline" onClick={() => setTo(bookingEmail)}>
                Use the booking&apos;s email ({bookingEmail})
              </button>
            ) : bookingEmail ? (
              "Taken from this booking - type another address to override."
            ) : (
              "This booking has no email on file - enter one."
            )
          }
        >
          <Input
            type="email"
            inputMode="email"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="guest@email.com"
            className={fieldControlClass}
          />
        </Field>
        <Field label="Template" required>
          <NativeSelect value={templateKey} onChange={(e) => setTemplateKey(e.target.value as TemplateKey)}>
            {(Object.keys(TEMPLATE_LABELS) as TemplateKey[]).map((key) => (
              <option key={key} value={key}>
                {TEMPLATE_LABELS[key]}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
    </ResponsiveSheet>
  );
}
