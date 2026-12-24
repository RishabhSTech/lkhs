-- AlterEnum
ALTER TYPE "PropertyGuestMessageKind" ADD VALUE 'LOCATION';
ALTER TYPE "PropertyGuestMessageKind" ADD VALUE 'WIFI';
ALTER TYPE "PropertyGuestMessageKind" ADD VALUE 'HOST_CONTACT';
ALTER TYPE "PropertyGuestMessageKind" ADD VALUE 'GOOD_TO_KNOW';
ALTER TYPE "PropertyGuestMessageKind" ADD VALUE 'LOCAL_TIPS';

-- CreateTable
CREATE TABLE "GuestJourneyMessage" (
    "id" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "step" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuestJourneyMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GuestJourneyMessage_reservationId_step_key" ON "GuestJourneyMessage"("reservationId", "step");
