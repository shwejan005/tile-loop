// Reference cases for the Phase 1 quote and quantity rules.
//
// STATUS: provisional. Each expected value below was worked out by hand by the assistant that
// wrote the code, from the arithmetic shown in `derivation`. The audit requires expected values
// to be calculated independently by a second person and frozen BEFORE comparison. Until that
// happens `verifiedBy` stays null and these cases only guard against regressions; they are not
// evidence that the planner or the pricing is correct. Do not cite them as accuracy results.

export const REFERENCE_STATUS = { verifiedBy: null, verifiedAt: null, note: "provisional, hand-derived by the implementer" };

// Pricing: purchased cartons, never floor area. Minor units are fils (1 AED = 100 fils).
export const PRICING_CASES = [
  {
    id: "per-carton",
    basis: { tiles: 63, tilesPerCarton: 8 },
    listing: { price: "96", priceUnit: "carton" },
    derivation: "ceil(63/8)=8 cartons; 8 × 96.00 = 768.00 AED",
    expected: { cartons: 8, subtotalMinor: 76800 },
  },
  {
    id: "per-tile",
    basis: { tiles: 63, tilesPerCarton: 8 },
    listing: { price: "12.5", priceUnit: "tile" },
    derivation: "8 cartons × 8 tiles = 64 tiles; 64 × 12.50 = 800.00 AED",
    expected: { cartons: 8, subtotalMinor: 80000 },
  },
  {
    id: "per-m2",
    basis: { tiles: 63, tilesPerCarton: 8 },
    listing: { price: "80", priceUnit: "m2" },
    extras: { coveragePerCartonM2: "1.44" },
    derivation: "8 cartons × 1.44 m2 = 11.52 m2; 11.52 × 80.00 = 921.60 AED",
    expected: { cartons: 8, subtotalMinor: 92160 },
  },
  {
    id: "per-m2-half-up",
    basis: { tiles: 1, tilesPerCarton: 3 },
    listing: { price: "33.333", priceUnit: "m2" },
    extras: { coveragePerCartonM2: "1.5" },
    derivation: "1 carton × 1.5 × 33.333 = 49.9995 AED = 4999.95 fils, rounded half up once to 5000 fils",
    expected: { cartons: 1, subtotalMinor: 5000 },
  },
];

// Quote totals: line subtotals, then discounts, then delivery, then tax.
export const QUOTE_CASES = [
  {
    id: "discount-delivery-tax-exclusive",
    lines: [{ subtotalMinor: 76800 }, { subtotalMinor: 92160, discount: { kind: "percent", value: "5", reason: "Showroom offer" } }],
    delivery: { amountMinor: 15000 },
    tax: { ratePercent: "5", pricesIncludeTax: false },
    derivation: [
      "line 2 discount: 5% of 921.60 = 46.08 -> line 2 total 875.52",
      "after discounts: 768.00 + 875.52 = 1643.52",
      "plus delivery 150.00 = 1793.52",
      "tax 5% of 1793.52 = 89.676 -> 89.68 (half up); total 1883.20",
    ],
    expected: { subtotalMinor: 168960, lineDiscountsMinor: 4608, deliveryMinor: 15000, taxMinor: 8968, totalMinor: 188320 },
  },
  {
    id: "tax-inclusive",
    lines: [{ subtotalMinor: 10500 }],
    delivery: null,
    tax: { ratePercent: "5", pricesIncludeTax: true },
    derivation: "105.00 includes 5% tax: tax = 105.00 × 5/105 = 5.00; total stays 105.00",
    expected: { subtotalMinor: 10500, taxMinor: 500, totalMinor: 10500 },
  },
];

// Quantities across rooms: the reserve is applied once to the project total and cartons are rounded once.
export const QUANTITY_CASES = [
  {
    id: "three-rooms-one-product",
    stockTilesBySurface: [10, 10, 10],
    reservePercent: "10",
    tilesPerCarton: 8,
    derivation: "T=30; N=ceil(30×1.10)=33; C=ceil(33/8)=5; purchased 40. Per-room rounding would give 3 × ceil(11/8)=6 cartons.",
    expected: { stockTiles: 30, tilesAfterReserve: 33, cartons: 5, purchasedTiles: 40 },
  },
  {
    id: "reserve-zero",
    stockTilesBySurface: [16],
    reservePercent: "0",
    tilesPerCarton: 8,
    derivation: "N=16; C=2; no rounding surplus",
    expected: { stockTiles: 16, tilesAfterReserve: 16, cartons: 2, purchasedTiles: 16 },
  },
  {
    id: "exact-reserve-no-float-overshoot",
    stockTilesBySurface: [50],
    reservePercent: "10",
    tilesPerCarton: 8,
    derivation: "50 × 1.10 = 55 exactly; C=ceil(55/8)=7; purchased 56",
    expected: { stockTiles: 50, tilesAfterReserve: 55, cartons: 7, purchasedTiles: 56 },
  },
  {
    id: "two-products-same-format",
    products: [{ tilesPerCarton: 6 }, { tilesPerCarton: 10 }],
    stockTilesBySurface: [20],
    reservePercent: "10",
    derivation: "Same T=20, N=22. Carton 6: ceil(22/6)=4 (24 tiles). Carton 10: ceil(22/10)=3 (30 tiles).",
    expected: [{ cartons: 4, purchasedTiles: 24 }, { cartons: 3, purchasedTiles: 30 }],
  },
];

// Layout cases: expected stock tiles worked out from the room and tile sizes alone, with zero grout and zero kerf.
export const ENGINE_CASES = [
  {
    id: "rectangle-straight-no-cuts",
    form: { roomWidth: 2400, roomLength: 1800, tileWidth: 600, tileLength: 600, grout: 0, kerf: 0, reserve: 0 },
    derivation: "2400/600 = 4 columns, 1800/600 = 3 rows, every tile whole: 12 tiles",
    expected: { stockTiles: 12, cutPieces: 0 },
  },
];
