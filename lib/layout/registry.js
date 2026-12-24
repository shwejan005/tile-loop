export const DEFAULT_LAYOUT_PATTERN = "straight";

const strategies = Object.freeze({
  straight: Object.freeze({
    id: "straight",
    label: "Straight lay",
    availability: "supported",
    version: "straight-grid-v1",
  }),
  "half-offset": Object.freeze({
    id: "half-offset",
    label: "Half-offset",
    availability: "supported",
    version: "half-offset-grid-v1",
  }),
  "third-offset": Object.freeze({
    id: "third-offset",
    label: "One-third offset",
    availability: "supported",
    version: "third-offset-grid-v1",
  }),
  "two-thirds-offset": Object.freeze({
    id: "two-thirds-offset",
    label: "Two-thirds offset",
    availability: "supported",
    version: "two-thirds-offset-grid-v1",
  }),
  "quarter-offset": Object.freeze({
    id: "quarter-offset",
    label: "Quarter offset",
    availability: "supported",
    version: "quarter-offset-grid-v1",
  }),
  "diagonal-half-offset": Object.freeze({
    id: "diagonal-half-offset",
    label: "Diagonal half-offset",
    availability: "supported",
    version: "diagonal-half-offset-grid-v1",
  }),
  diagonal: Object.freeze({
    id: "diagonal",
    label: "Diagonal",
    availability: "supported",
    version: "diagonal-grid-v1",
  }),
  herringbone: Object.freeze({
    id: "herringbone",
    label: "Herringbone",
    availability: "supported",
    version: "herringbone-domino-v1",
  }),
});

export function getLayoutStrategy(patternId = DEFAULT_LAYOUT_PATTERN) {
  return Object.hasOwn(strategies, patternId) ? strategies[patternId] : null;
}
