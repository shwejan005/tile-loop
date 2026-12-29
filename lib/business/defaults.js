// UAE-only defaults. Region, currency, units and tax are configuration, not a plan
// to serve other markets. Every value marked PLACEHOLDER is a stand-in that a seller
// must replace; nothing here is a measured or agreed figure.

export const REGION = Object.freeze({
  code: "AE",
  currency: "AED",
  currencyMinorUnitExponent: 2,
  locale: "en-AE",
  timezone: "Asia/Dubai",
  lengthUnit: "mm",
  areaUnit: "m2",
  phoneCountryCode: "971",
});

/**
 * Seller settings. `null` means "the seller has not decided": the quote builder
 * refuses to send until the settings it needs are set, and the audit explicitly
 * leaves these numbers to the first seller.
 */
export const SELLER_SETTING_DEFAULTS = Object.freeze({
  quoteValidityDays: null,
  taxRatePercent: null,
  pricesIncludeTax: false,
  sellsFullCartonsOnly: true,
  minimumIncrementTiles: null,
  termsVersion: null,
  termsText: null,
  supportContact: null,
  whatsappNumber: null,
  reservePercent: 10,
});

// Planner defaults mirror the current form defaults in lib/planner.js (grout 3 mm,
// kerf 3 mm, 10% reserve, straight lay). The reserve default stays at 10% until pilot
// outcomes justify changing it.
export const QUICK_PLAN_DEFAULTS = Object.freeze({
  grout: 3,
  kerf: 3,
  reserve: 10,
  pattern: "straight",
  orientation: "standard",
});

// PLACEHOLDER import thresholds. The audit says these are settings to agree with the
// first seller and sets no numbers. They exist so the validator can run; an
// organisation may override each one in its settings.
export const IMPORT_THRESHOLD_PLACEHOLDERS = Object.freeze({
  coverageTolerancePercent: 2,
  priceOutlierRatio: 3,
});

// The planning engine accepts tile sides between these limits (see validateForm in lib/planner.js).
export const PLANNER_TILE_SIDE_LIMITS_MM = Object.freeze({ min: 50, max: 3000 });

/** PLACEHOLDER: stock older than this many days is shown as "may be out of date". The first seller decides. */
export const STOCK_STALE_DAYS = 7;

// PLACEHOLDER: a sent quote counts as "expiring soon" this many days before its valid-until date. Confirm with the first sellers.
export const QUOTE_EXPIRING_SOON_DAYS = 3;

// PLACEHOLDER repair-spare recommendation: a percentage of the tiles installed, never fewer than a minimum.
// This is a starting point the showroom replaces with its own policy; it is not an industry standard. The
// recommendation is only a suggestion: the seller edits the number per tile on every quote.
export const SPARE_RECOMMENDATION_PLACEHOLDER = Object.freeze({ percent: 2, minimumTiles: 2 });
