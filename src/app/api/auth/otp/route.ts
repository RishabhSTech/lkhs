import { NextResponse } from "next/server";
import { z } from "zod";
import { isEmail, normalizeIdentifier, requestOtp, signInAllowedFor } from "@/lib/auth/otp";
import { checkRateLimit } from "@/lib/rate-limit";

const schema = z.object({ identifier: z.string().min(5) });

export async function POST(request: Request) {
  // Per-IP cap stops one source spraying OTPs at many targets; per-identifier
  // cap stops one target being bombed from rotating IPs.
  const ipLimited = await checkRateLimit(request, { bucket: "otp-ip", limit: 10, windowSeconds: 900 });
  if (ipLimited) return ipLimited;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Enter your email address or mobile number and we'll send a code." },
      { status: 400 },
    );
  }

  const identifier = normalizeIdentifier(parsed.data.identifier);
  if (!signInAllowedFor(identifier)) {
    return NextResponse.json(
      {
        error: isEmail(identifier)
          ? "We can't send sign-in emails right now. Please try again shortly or continue with Google."
          : "Sign-in by mobile number isn't available yet. Use your email address or continue with Google.",
      },
      { status: 400 },
    );
  }

  const identifierLimited = await checkRateLimit(request, {
    bucket: "otp-identifier",
    limit: 5,
    windowSeconds: 900,
    key: identifier.toLowerCase(),
  });
  if (identifierLimited) return identifierLimited;

  const { delivered, devCode } = await requestOtp(identifier);

  // devCode is only ever non-null outside production (see requestOtp). In
  // production a code that failed to send is reported as a failure rather
  // than handed back here.
  if (!delivered && !devCode) {
    return NextResponse.json(
      { error: "We couldn't send your code. Please try again in a minute." },
      { status: 502 },
    );
  }

  return NextResponse.json({ sent: true, devCode });
}
