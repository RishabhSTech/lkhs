-- CreateTable
CREATE TABLE "DynamicPricing" (
    "propertyId" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT false,
    "minPrice" DECIMAL(12,2),
    "maxPrice" DECIMAL(12,2),
    "demandEnabled" BOOLEAN NOT NULL DEFAULT true,
    "highDemandThreshold" INTEGER NOT NULL DEFAULT 60,
    "highDemandMarkup" DECIMAL(6,2) NOT NULL DEFAULT 15,
    "lowDemandThreshold" INTEGER NOT NULL DEFAULT 20,
    "lowDemandDiscount" DECIMAL(6,2) NOT NULL DEFAULT 10,
    "lowDemandWithinDays" INTEGER NOT NULL DEFAULT 14,
    "gapEnabled" BOOLEAN NOT NULL DEFAULT true,
    "gapMaxNights" INTEGER NOT NULL DEFAULT 2,
    "gapDiscount" DECIMAL(6,2) NOT NULL DEFAULT 15,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DynamicPricing_pkey" PRIMARY KEY ("propertyId")
);

-- AddForeignKey
ALTER TABLE "DynamicPricing" ADD CONSTRAINT "DynamicPricing_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
