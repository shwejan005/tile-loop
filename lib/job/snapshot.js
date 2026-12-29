import { ALGORITHM_VERSION } from "./room-layout.js";

const r1 = (value) => Math.round(value * 10) / 10;

/** Compact, JSON-safe copy of one drawn piece. Rectangles are four numbers; other shapes keep their outline. */
function pieceRecord(piece, source) {
  const rect = piece.shape === "rectangle" || piece.full;
  const record = { id: piece.id, n: piece.number, x: r1(piece.x), y: r1(piece.y), w: r1(piece.displayW ?? piece.w), h: r1(piece.displayH ?? piece.h), cutW: r1(piece.w), cutH: r1(piece.h), full: Boolean(piece.full), narrow: Boolean(piece.belowMinimumCut) };
  if (!rect) record.outline = piece.geometry.flatMap((polygon) => polygon.map((ring) => ring.map(([x, y]) => [r1(x), r1(y)])));
  if (source) record.source = source;
  return record;
}

/**
 * Where each cut piece comes from, taken from the allocation that priced the job so the cut schedule, the drawing
 * and the quantities all describe the same thing.
 */
function sourcesFor(group, room) {
  const map = new Map();
  if (group.pool.method === "pooled") {
    for (const tile of group.pool.tiles) {
      for (const p of tile.placements) {
        if (p.roomId !== room.id) continue;
        map.set(p.pieceId, { tile: tile.tileId, x: r1(p.x), y: r1(p.y), fromRoom: p.roomId === tile.openedForRoomId ? null : tile.openedForRoom });
      }
    }
  } else {
    for (const piece of room.plan.pieces) {
      if (!piece.full) map.set(piece.id, { tile: `${room.id.slice(0, 4)}-S${piece.stockTile}`, x: r1(piece.stockX ?? 0), y: r1(piece.stockY ?? 0), fromRoom: null });
    }
  }
  return map;
}

const roundPoint = ([x, y]) => [r1(x), r1(y)];
function roomBounds(plan) { const b = plan.bounds; return { minX: r1(b.minX), minY: r1(b.minY), maxX: r1(b.maxX), maxY: r1(b.maxY) }; }
/** Outline of the installable floor (holes are openings and obstacles) for drawing an irregular room. */
function footprintOutline(plan) { return plan.footprint.flatMap((polygon) => polygon.map((ring) => ring.map(roundPoint))); }

/** Seller-side record of a job calculation: enough to rebuild the cut schedule and the offcut trail without recomputing. */
export function snapshotJob(job) {
  const groupByKey = new Map(job.groups.map((group) => [group.key, group]));
  return {
    algorithmVersion: job.algorithmVersion ?? ALGORITHM_VERSION,
    strategy: job.strategy,
    settings: job.settings,
    groups: job.groups.map((group) => ({
      key: group.key, productId: group.productId, tile: group.tileSides, requiredTiles: group.requiredTiles, independentTiles: group.independentTiles,
      areaLowerBoundTiles: group.areaLowerBoundTiles, allocation: group.pool.method, note: group.pool.note || null,
      tiles: group.pool.tiles.map((tile) => ({ id: tile.tileId, openedFor: tile.openedForRoom, placements: tile.placements.map((p) => ({ room: p.roomName, piece: p.pieceId, x: r1(p.x), y: r1(p.y), w: r1(p.width), h: r1(p.height) })) })),
      reuses: group.pool.reuses.map(({ pieceId, tileId, sourceRoom, targetRoom, crossRoom, cutW, cutH }) => ({ pieceId, tileId, sourceRoom, targetRoom, crossRoom, cutW: r1(cutW), cutH: r1(cutH) })),
      offcuts: group.pool.offcuts.map((o) => ({ id: o.id, tile: o.sourceTileId, sourceRoom: o.sourceRoom, x: r1(o.x), y: r1(o.y), w: r1(o.w), h: r1(o.h), status: o.status })),
    })),
    rooms: job.rooms.map((room) => {
      const sources = sourcesFor(groupByKey.get(room.groupKey), room);
      return {
        id: room.id, name: room.name, productId: room.productId, widthMm: room.widthMm, lengthMm: room.lengthMm, areaM2: room.areaM2,
        bounds: roomBounds(room.plan), outline: room.irregular ? footprintOutline(room.plan) : undefined,
        fullTiles: room.fullTiles, cutPieces: room.cutPieces, smallestCutMm: room.smallestCutMm, standaloneTiles: room.standaloneTiles,
        purchasedForRoom: room.purchasedForRoom, cutsFromOtherRooms: room.cutsFromOtherRooms, cutsSuppliedToOtherRooms: room.cutsSuppliedToOtherRooms,
        origin: room.origin ? { x: r1(room.origin.x), y: r1(room.origin.y) } : null,
        validation: { ok: room.validation.ok, overlapMm2: r1(room.validation.overlapMm2), outsideMm2: r1(room.validation.outsideMm2), gapMm2: room.validation.gapMm2 == null ? null : r1(room.validation.gapMm2), pieceAreaMm2: Math.round(room.validation.pieceAreaMm2), roomAreaMm2: Math.round(room.validation.roomAreaMm2) },
        warnings: room.plan.layoutWarnings || [],
        pieces: room.plan.pieces.map((piece) => pieceRecord(piece, sources.get(piece.id))),
      };
    }),
  };
}

/** What a customer may see of a job: the drawn layout, quantities and allowances. No offcut trail, no internal detail. */
export function customerJobView(snapshot, extras) {
  return {
    algorithmVersion: snapshot.algorithmVersion,
    strategy: snapshot.strategy,
    ...extras,
    rooms: snapshot.rooms.map((room) => ({
      id: room.id, name: room.name, productId: room.productId, widthMm: room.widthMm, lengthMm: room.lengthMm, areaM2: room.areaM2, bounds: room.bounds, ...(room.outline ? { outline: room.outline } : {}),
      fullTiles: room.fullTiles, cutPieces: room.cutPieces,
      pieces: room.pieces.map(({ id, x, y, w, h, full, narrow, outline }) => ({ id, x, y, w, h, full, narrow, ...(outline ? { outline } : {}) })),
    })),
  };
}
