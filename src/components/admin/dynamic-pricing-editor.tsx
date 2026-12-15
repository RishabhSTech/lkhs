"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { DynamicPricingSettings } from "@/lib/pricing/settings";

type NumberKey = {
  [K in keyof DynamicPricingSettings]: DynamicPricingSettings[K] extends number ? K : never;
}[keyof DynamicPricingSettings];

/** A small number box that sits inside a sentence. */
function InlineNumber({
  value,
  onChange,
  suffix,
  min = 0,
  max,
}: {
  value: string;
  onChange: (v: string) => void;
  suffix?: string;
  min?: number;
  max?: number;
}) {
  return (
    <span className="mx-1 inline-flex items-center gap-1 align-middle">
      <Input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-16 px-2 text-center tabular-nums"
      />
      {suffix && <span className="text-muted-foreground">{suffix}</span>}
    </span>
  );
}

function Section({
  title,
  enabled,
  onToggle,
  disabled,
  children,
}: {
  title: string;
  enabled: boolean;
  onToggle: (v: boolean) => void;
  disabled: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`rounded-lg border border-border p-3 ${disabled ? "opacity-60" : ""}`}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-foreground">{title}</span>
        <Switch checked={enabled} onCheckedChange={onToggle} disabled={disabled} aria-label={title} />
      </div>
      {enabled && <div className="mt-2 space-y-2 text-sm leading-9 text-muted-foreground">{children}</div>}
    </div>
  );
}

export function DynamicPricingEditor({
  propertyId,
  basePrice,
  initial,
  embedded = false,
}: {
  propertyId: string;
  basePrice: number;
  initial: DynamicPricingSettings;
  /** Inside its own card: drop the divider above. */
  embedded?: boolean;
}) {
  const router = useRouter();
  const [isEnabled, setIsEnabled] = useState(initial.isEnabled);
  const [demandEnabled, setDemandEnabled] = useState(initial.demandEnabled);
  const [gapEnabled, setGapEnabled] = useState(initial.gapEnabled);
  const [minPrice, setMinPrice] = useState(initial.minPrice == null ? "" : String(initial.minPrice));
  const [maxPrice, setMaxPrice] = useState(initial.maxPrice == null ? "" : String(initial.maxPrice));
  const [numbers, setNumbers] = useState<Record<NumberKey, string>>({
    highDemandThreshold: String(initial.highDemandThreshold),
    highDemandMarkup: String(initial.highDemandMarkup),
    lowDemandThreshold: String(initial.lowDemandThreshold),
    lowDemandDiscount: String(initial.lowDemandDiscount),
    lowDemandWithinDays: String(initial.lowDemandWithinDays),
    gapMaxNights: String(initial.gapMaxNights),
    gapDiscount: String(initial.gapDiscount),
  });
  const [saving, setSaving] = useState(false);

  const bind = (key: NumberKey) => ({
    value: numbers[key],
    onChange: (v: string) => setNumbers((prev) => ({ ...prev, [key]: v })),
  });

  async function save(nextEnabled = isEnabled) {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/pricing/dynamic", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId,
          isEnabled: nextEnabled,
          minPrice: minPrice === "" ? null : Number(minPrice),
          maxPrice: maxPrice === "" ? null : Number(maxPrice),
          demandEnabled,
          gapEnabled,
          ...Object.fromEntries(Object.entries(numbers).map(([k, v]) => [k, Number(v)])),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not save dynamic pricing.");
      toast.success(nextEnabled ? "Dynamic pricing saved" : "Dynamic pricing turned off");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save dynamic pricing.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={embedded ? "" : "mt-5 border-t border-border pt-4"}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-1.5 text-[0.6875rem] font-semibold tracking-wide text-muted-foreground uppercase">
            <Sparkles className="size-3.5" />
            Dynamic pricing
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Moves the nightly price up or down on its own, based on how busy we are. Date overrides
            still win.
          </p>
        </div>
        <Switch
          checked={isEnabled}
          disabled={saving}
          aria-label="Dynamic pricing"
          onCheckedChange={(v) => {
            setIsEnabled(v);
            // Turning it off takes effect straight away; turning it on lets
            // staff review the settings first.
            if (!v) void save(false);
          }}
        />
      </div>

      {isEnabled && (
        <div className="mt-3 space-y-3">
          <Section
            title="Follow demand"
            enabled={demandEnabled}
            onToggle={setDemandEnabled}
            disabled={saving}
          >
            <p>
              When at least
              <InlineNumber {...bind("highDemandThreshold")} suffix="%" min={1} max={100} />
              of our other homes are booked that night, raise the price by
              <InlineNumber {...bind("highDemandMarkup")} suffix="%" max={100} />.
            </p>
            <p>
              When fewer than
              <InlineNumber {...bind("lowDemandThreshold")} suffix="%" max={100} />
              are booked and the night is within
              <InlineNumber {...bind("lowDemandWithinDays")} suffix="days" />, lower it by
              <InlineNumber {...bind("lowDemandDiscount")} suffix="%" max={100} />.
            </p>
          </Section>

          <Section
            title="Fill gap nights"
            enabled={gapEnabled}
            onToggle={setGapEnabled}
            disabled={saving}
          >
            <p>
              When
              <InlineNumber {...bind("gapMaxNights")} suffix="nights" min={1} max={7} />
              or fewer are left free between two bookings, lower them by
              <InlineNumber {...bind("gapDiscount")} suffix="%" max={100} />.
            </p>
          </Section>

          <div className="rounded-lg border border-border p-3">
            <span className="text-sm font-medium text-foreground">Price limits</span>
            <p className="mt-1 text-xs text-muted-foreground">
              Optional. The automatic price never goes outside these. Base rate is ₹
              {basePrice.toLocaleString("en-IN")}.
            </p>
            <div className="mt-2 grid grid-cols-2 gap-3">
              <Input
                type="number"
                min={0}
                placeholder="Lowest ₹"
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
                aria-label="Lowest price"
              />
              <Input
                type="number"
                min={0}
                placeholder="Highest ₹"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                aria-label="Highest price"
              />
            </div>
          </div>

          <Button onClick={() => save(true)} disabled={saving}>
            {saving && <Loader2 className="animate-spin" />}
            Save dynamic pricing
          </Button>
        </div>
      )}
    </div>
  );
}
