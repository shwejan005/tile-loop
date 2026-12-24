import { nestPieces } from "../cutting/nesting.js";
import { allocateCutsToStock, describeOffcuts } from "../cutting/offcut-allocation.js";
import {
  intersectWithRectangle,
  multiPolygonArea,
  multiPolygonBounds,
  rectanglePolygon,
  roomFootprint,
  rotateMultiPolygon,
  subtractMultiPolygon,
  withoutSpecks,
} from "../geometry/operations.js";

const EPSILON = 1e-7;
const MAX_POLYGON_CELLS = 2_000;

function centeredAxis(min, max, tileSize, grout, layoutStart, originOffset = null) {
  const extent = max - min;
  const pitch = tileSize + grout;
  if (Number.isFinite(originOffset)) {
    // The first grid line sits `originOffset` mm before the room's minimum edge.
    const offset = ((originOffset % pitch) + pitch) % pitch;
    const start = min - offset;
    return { start, count: Math.max(1, Math.ceil((max - start + grout) / pitch - 1e-9)), pitch };
  }
  const count = Math.max(1, Math.ceil((extent + grout) / pitch));
  const occupied = count * tileSize + (count - 1) * grout;
  return { start: layoutStart === "top-left" ? min : (min + max - occupied) / 2, count, pitch };
}

/** Grid origin of a layout, expressed as offsets in [0, pitch) before the room's minimum edges. */
export function layoutOriginOffset(axis, min) {
  return ((min - axis.start) % axis.pitch + axis.pitch) % axis.pitch;
}

function isFullCell(geometry, tileWidth, tileLength) {
  return Math.abs(multiPolygonArea(geometry) - tileWidth * tileLength)
    <= Math.max(EPSILON, tileWidth * tileLength * 1e-10);
}

function shapeKind(polygon, full) {
  if (full) return "rectangle";
  if (!polygon || polygon.length !== 1 || polygon[0].length !== 5) return "polygon";
  const bounds = multiPolygonBounds([polygon]);
  const corners = new Set(polygon[0].slice(0, -1).map(([x, y]) => `${x === bounds.minX || x === bounds.maxX ? x : "_"}:${y === bounds.minY || y === bounds.maxY ? y : "_"}`));
  return corners.size === 4 ? "rectangle" : "polygon";
}

function cellColumnRange(axis, min, max, shift, tileSize) {
  const first = Math.floor((min - axis.start - shift - tileSize) / axis.pitch) + 1;
  const last = Math.ceil((max - axis.start - shift) / axis.pitch) - 1;
  return { first, last };
}

/**
 * Leftover stock after rectangle packing. Every cut already has exactly one
 * source (its stock tile), so these offcuts are not promised to any piece.
 * An offcut counts as reusable only when a MIN_REMNANT_SIDE square fits in it.
 */
export function buildShapeRemnants(nesting, tileWidth, tileLength) {
  const remnants = [];
  for (const [sheetIndex, sheet] of nesting.sheets.entries()) {
    const occupied = sheet.placements.map((placement) => rectanglePolygon(
      placement.x,
      placement.y,
      placement.width,
      placement.height,
    ));
    const free = subtractMultiPolygon(rectanglePolygon(0, 0, tileWidth, tileLength), ...occupied);
    remnants.push(...describeOffcuts(free, sheetIndex + 1));
  }
  return remnants.sort((a, b) => b.areaMm2 - a.areaMm2);
}

/**
 * Lay axis-aligned tile stock over a polygonal footprint, clipping each tile
 * against room zones, floor openings, and obstacles. Diagonal patterns rotate
 * the room into tile coordinates for calculation and back for display.
 */
export function buildPolygonLayout({ roomGeometry, tileWidth, tileLength, grout, kerf, pattern = "straight", layoutStart = "centered", allowCutRotation = false, originOffset = null, evaluateOnly = false }) {
  let footprint = roomFootprint(roomGeometry);
  if (!footprint.length) return { error: "The room geometry has no installable floor area." };
  const originalBounds = multiPolygonBounds(footprint);
  const diagonal = pattern === "diagonal" || pattern === "diagonal-half-offset";
  const angle = diagonal ? Math.PI / 4 : 0;
  if (diagonal) {
    const centerX = (originalBounds.minX + originalBounds.maxX) / 2;
    const centerY = (originalBounds.minY + originalBounds.maxY) / 2;
    footprint = rotateMultiPolygon(footprint, -angle, centerX, centerY);
  }
  const layoutBounds = multiPolygonBounds(footprint);
  const columnGrid = centeredAxis(layoutBounds.minX, layoutBounds.maxX, tileWidth, grout, layoutStart, originOffset?.x);
  const rowGrid = centeredAxis(layoutBounds.minY, layoutBounds.maxY, tileLength, grout, layoutStart, originOffset?.y);
  const origin = { x: layoutOriginOffset(columnGrid, layoutBounds.minX), y: layoutOriginOffset(rowGrid, layoutBounds.minY) };
  const maxCandidates = rowGrid.count * (columnGrid.count + (pattern.includes("offset") ? 2 : 0));
  if (maxCandidates > MAX_POLYGON_CELLS) {
    return { error: `This geometry would create more than ${MAX_POLYGON_CELLS} tile positions. Increase the tile size or simplify the room outline.` };
  }

  const cells = [];
  const pieces = [];
  const minColumn = -1;
  let maxColumn = columnGrid.count;
  let cellIndex = 0;
  for (let row = 0; row < rowGrid.count; row += 1) {
    const tileY = rowGrid.start + row * rowGrid.pitch;
    const phase = row % 3;
    const shift = pattern === "half-offset" || pattern === "diagonal-half-offset"
      ? (row % 2 === 1 ? columnGrid.pitch / 2 : 0)
      : pattern === "third-offset"
        ? phase * columnGrid.pitch / 3
        : pattern === "two-thirds-offset"
          ? ((3 - phase) % 3) * columnGrid.pitch / 3
          : pattern === "quarter-offset"
            ? (row % 4) * columnGrid.pitch / 4
            : 0;
    const range = cellColumnRange(columnGrid, layoutBounds.minX, layoutBounds.maxX, shift, tileWidth);
    maxColumn = Math.max(maxColumn, range.last);
    for (let column = range.first; column <= range.last; column += 1) {
      const tileX = columnGrid.start + shift + column * columnGrid.pitch;
      const fragment = withoutSpecks(intersectWithRectangle(footprint, tileX, tileY, tileWidth, tileLength));
      const areaMm2 = multiPolygonArea(fragment);
      if (areaMm2 <= EPSILON) continue;
      cellIndex += 1;
      const bounds = multiPolygonBounds(fragment);
      const full = isFullCell(fragment, tileWidth, tileLength);
      const cell = {
        id: `cell-${cellIndex}`,
        number: cellIndex,
        row: row + 1,
        column: column + 1,
        tileX,
        tileY,
        w: bounds.widthMm,
        h: bounds.lengthMm,
        areaMm2,
        full,
        geometry: fragment,
        pieceIds: [],
      };
      cells.push(cell);

      for (const polygon of fragment) {
        const geometry = [polygon];
        const pieceBounds = multiPolygonBounds(geometry);
        const pieceFull = fragment.length === 1 && full;
        const number = pieces.length + 1;
        const displayGeometry = diagonal
          ? rotateMultiPolygon(geometry, angle, (originalBounds.minX + originalBounds.maxX) / 2, (originalBounds.minY + originalBounds.maxY) / 2)
          : geometry;
        const displayBounds = multiPolygonBounds(displayGeometry);
        const edges = [];
        if (Math.abs(displayBounds.minX - originalBounds.minX) < EPSILON) edges.push("Left");
        if (Math.abs(displayBounds.maxX - originalBounds.maxX) < EPSILON) edges.push("Right");
        if (Math.abs(displayBounds.minY - originalBounds.minY) < EPSILON) edges.push("Top");
        if (Math.abs(displayBounds.maxY - originalBounds.maxY) < EPSILON) edges.push("Bottom");
        const piece = {
          id: `P-${String(number).padStart(4, "0")}`,
          number,
          sourceCellId: cell.id,
          row: cell.row,
          column: cell.column,
          x: displayBounds.minX,
          y: displayBounds.minY,
          displayW: displayBounds.widthMm,
          displayH: displayBounds.lengthMm,
          w: pieceBounds.widthMm,
          h: pieceBounds.lengthMm,
          full: pieceFull,
          shape: shapeKind(polygon, pieceFull),
          edges,
          location: edges.length ? edges.join("-") : "Interior",
          areaMm2: multiPolygonArea(geometry),
          geometry: displayGeometry,
          layoutGeometry: geometry,
        };
        pieces.push(piece);
        cell.pieceIds.push(piece.id);
      }
    }
  }
  if (!cells.length) return { error: "No tile positions intersect the installable floor area." };

  const packedCells = cells.map((cell) => ({
    number: cell.number,
    w: cell.w,
    h: cell.h,
    full: cell.full,
    rotatable: !cell.full && cell.geometry.length === 1 && cell.geometry[0].length === 1
      && shapeKind(cell.geometry[0], false) === "rectangle",
  }));
  const nesting = nestPieces(packedCells, tileWidth, tileLength, kerf, { allowRotation: allowCutRotation });
  if (nesting.error) return nesting;
  if (evaluateOnly) {
    // Search mode: enough to score a candidate origin without building
    // schedules, offcuts, or display geometry.
    return { pieces, cells, stockTiles: nesting.stockTiles, origin };
  }

  // Rectangle packing treats each cut as its bounding box. The shape-aware
  // pass uses true outlines and can supply a cut from another cut's offcut.
  // Use it only when it needs fewer tiles, so a plan never gets worse.
  // Rectangle-only cuts are already packed exactly, so only shaped cuts
  // (angled walls, diagonal patterns, obstacles) can gain from this pass.
  const hasShapedCut = cells.some((cell) => !cell.full
    && !(cell.geometry.length === 1 && cell.geometry[0].length === 1 && shapeKind(cell.geometry[0], false) === "rectangle"));
  const allocation = hasShapedCut
    ? allocateCutsToStock(cells, { tileWidth, tileLength, kerf, allowRotation: allowCutRotation, mustBeat: nesting.stockTiles })
    : null;
  const useShapeAllocation = Boolean(allocation) && allocation.stockTiles < nesting.stockTiles;
  const byNumber = new Map(packedCells.map((cell) => [cell.number, cell]));
  let fullTile = 0;
  for (const cell of cells) {
    if (useShapeAllocation) {
      if (cell.full) {
        fullTile += 1;
        Object.assign(cell, { stockTile: fullTile, stockX: 0, stockY: 0, stockRotated: false, stockTransform: "identity", stockSource: "new-tile" });
      } else {
        const assignment = allocation.assignments.get(cell.number);
        Object.assign(cell, {
          stockTile: assignment.stockTile,
          stockX: assignment.stockX,
          stockY: assignment.stockY,
          stockRotated: assignment.stockTransform === "rotate-90" || assignment.stockTransform === "rotate-270",
          stockTransform: assignment.stockTransform,
          stockGeometry: assignment.stockGeometry,
          stockSource: assignment.sourceKind,
        });
      }
      continue;
    }
    const packed = byNumber.get(cell.number);
    cell.stockTile = packed.stockTile;
    cell.stockX = packed.stockX;
    cell.stockY = packed.stockY;
    cell.stockRotated = packed.stockRotated;
    cell.stockTransform = packed.stockRotated ? "rotate-90" : "identity";
  }
  const cellById = new Map(cells.map((cell) => [cell.id, cell]));
  for (const piece of pieces) {
    const cell = cellById.get(piece.sourceCellId);
    piece.stockTile = cell.stockTile;
    piece.stockX = cell.stockX;
    piece.stockY = cell.stockY;
    piece.stockRotated = cell.stockRotated;
    piece.stockTransform = cell.stockTransform;
    if (cell.stockSource) piece.stockSource = cell.stockSource;
  }
  const stockTiles = useShapeAllocation ? allocation.stockTiles : nesting.stockTiles;

  const cutPieces = pieces.filter((piece) => !piece.full);
  const scheduleMap = new Map();
  for (const piece of pieces) {
    const key = `${Math.round(piece.w * 100)}x${Math.round(piece.h * 100)}:${piece.shape}:${piece.full}`;
    const entry = scheduleMap.get(key) || {
      w: piece.w,
      h: piece.h,
      shape: piece.shape,
      full: piece.full,
      qty: 0,
      locations: new Set(),
      pieceIds: [],
    };
    entry.qty += 1;
    entry.locations.add(piece.location);
    entry.pieceIds.push(piece.id);
    scheduleMap.set(key, entry);
  }
  const schedule = [...scheduleMap.values()].sort((a, b) => a.full === b.full ? b.w * b.h - a.w * a.h : a.full ? -1 : 1);
  const remnants = useShapeAllocation ? allocation.offcuts : buildShapeRemnants(nesting, tileWidth, tileLength);
  const cutPaths = cutPieces.reduce((sum, piece) => sum + piece.layoutGeometry.reduce((ringCount, polygon) => ringCount + polygon.length, 0), 0);
  const displayFootprint = diagonal
    ? rotateMultiPolygon(footprint, angle, (originalBounds.minX + originalBounds.maxX) / 2, (originalBounds.minY + originalBounds.maxY) / 2)
    : footprint;

  return {
    columns: Array.from({ length: Math.max(1, maxColumn - minColumn + 1) }, (_, index) => index),
    rows: Array.from({ length: rowGrid.count }, (_, index) => index),
    cells,
    pieces,
    cutPieces,
    fullCount: pieces.filter((piece) => piece.full).length,
    cutPaths,
    cutEdges: cutPaths,
    schedule,
    stockTiles,
    offcutAllocation: {
      method: useShapeAllocation ? "shape-aware" : "rectangle-guillotine",
      rectangleStockTiles: nesting.stockTiles,
      shapeAwareStockTiles: allocation ? allocation.stockTiles : null,
      cutsFromOffcuts: useShapeAllocation ? allocation.cutsFromOffcuts : null,
      shapeAwareChecked: hasShapedCut,
    },
    layoutOrigin: origin,
    remnants,
    remnantCount: remnants.length,
    remnantArea: remnants.reduce((sum, remnant) => sum + remnant.areaMm2, 0),
    floorAreaMm2: multiPolygonArea(displayFootprint),
    bounds: originalBounds,
    footprint: displayFootprint,
    pattern,
  };
}
