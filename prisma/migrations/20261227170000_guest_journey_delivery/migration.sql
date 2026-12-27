-- Meta's message id on each guest journey message, so delivery updates can find it.
ALTER TABLE "GuestJourneyMessage" ADD COLUMN "waMessageId" TEXT;
CREATE UNIQUE INDEX "GuestJourneyMessage_waMessageId_key" ON "GuestJourneyMessage"("waMessageId");
