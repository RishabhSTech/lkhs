-- CreateEnum
CREATE TYPE "PropertyGuestMessageKind" AS ENUM ('CHECK_IN', 'CHECK_OUT', 'HOUSE_RULES');

-- AlterTable
ALTER TABLE "Reservation" ADD COLUMN     "advancePaid" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "PropertyGuestMessage" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "kind" "PropertyGuestMessageKind" NOT NULL,
    "body" TEXT NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PropertyGuestMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PropertyGuestMessage_propertyId_kind_key" ON "PropertyGuestMessage"("propertyId", "kind");

-- AddForeignKey
ALTER TABLE "PropertyGuestMessage" ADD CONSTRAINT "PropertyGuestMessage_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

