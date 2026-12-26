-- Full team messages waiting behind a "Show update" notice (team text only).
CREATE TABLE "WhatsAppTeamPending" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppTeamPending_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WhatsAppTeamPending_phone_createdAt_idx" ON "WhatsAppTeamPending"("phone", "createdAt");
