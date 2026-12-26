"use client";

import { useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** The link the lead forwards to the group. It only lets each person add
 * their own ID: it can't open this page or show anyone else's details. */
export function ShareLinkBox({ shareUrl, propertyName, othersLeft }: { shareUrl: string; propertyName: string; othersLeft: number }) {
  const [copied, setCopied] = useState(false);
  const message = `Hi! For our stay at ${propertyName}, please add your ID for check-in here. It takes a minute, just a photo: ${shareUrl}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      toast.success("Link copied.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. Press and hold the link to copy it.");
    }
  }

  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title: "Check-in", text: message });
        return;
      } catch {
        // Closed the share sheet - nothing to do.
        return;
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="rounded-xl border border-brand-blue/20 bg-brand-blue/5 p-5">
      <h3 className="font-heading text-lg text-foreground">Let your group add their own</h3>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
        Send this link to your group chat. Each person snaps their own ID on their phone
        {othersLeft > 0 ? `, and it counts towards the ${othersLeft} still to add` : ""}. They won&apos;t see anyone
        else&apos;s details.
      </p>
      <div className="mt-3 truncate rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs text-muted-foreground">
        {shareUrl}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" onClick={share}>
          <Share2 /> Share with group
        </Button>
        <Button type="button" variant="outline" onClick={copy}>
          {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy link"}
        </Button>
      </div>
    </div>
  );
}
