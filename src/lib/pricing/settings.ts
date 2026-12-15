/** Dynamic pricing settings as the admin editor sees them (plain numbers). */
export type DynamicPricingSettings = {
  isEnabled: boolean;
  minPrice: number | null;
  maxPrice: number | null;
  demandEnabled: boolean;
  highDemandThreshold: number;
  highDemandMarkup: number;
  lowDemandThreshold: number;
  lowDemandDiscount: number;
  lowDemandWithinDays: number;
  gapEnabled: boolean;
  gapMaxNights: number;
  gapDiscount: number;
};

export const DEFAULT_DYNAMIC_PRICING: DynamicPricingSettings = {
  isEnabled: false,
  minPrice: null,
  maxPrice: null,
  demandEnabled: true,
  highDemandThreshold: 60,
  highDemandMarkup: 15,
  lowDemandThreshold: 20,
  lowDemandDiscount: 10,
  lowDemandWithinDays: 14,
  gapEnabled: true,
  gapMaxNights: 2,
  gapDiscount: 15,
};
