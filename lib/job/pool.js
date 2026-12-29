import { nestPieces, MIN_REMNANT_SIDE } from "../cutting/nesting.js";

const EPSILON = 1e-7;

/**
 * Whole-job cut allocation for ONE material group: rooms that use the same tile product in the same
 * stock-tile frame. Every cut piece from every room goes into one pool and is packed onto stock tiles,
 * so a tile opened for one room can supply a cut in another. Each cut gets exactly one placement, and a
 * placement occupies its own rectangle on its tile, so an offcut area can never be allocated twice.
 *
 * What counts as a valid reuse (all enforced by the packer and re-checked by auditPool):
 *   - the piece fits the tile's free rectangle in the orientation it is cut (quarter turns only if allowed)
 *   - the saw kerf is added on every cut side shorter than the tile
 *   - pieces keep their own size: a 40x80 offcut never satisfies a 35x85 cut, even though the areas are close
 * Not modelled: factory-edge or rectified-edge requirements on a cut side, directional glaze or veining.
 * A showroom should treat the allocation as a plan the installer confirms on site.
 *
 * rooms: [{ roomId, name, plan }] where plan is a calculatePlan result with `cells`
 * Returns the pooled allocation, or the independent one when pooling would not use fewer tiles.
 */
export function poolGroup({ rooms, tileWidth, tileLength, kerf = 0, allowRotation = false }) {
  const independentTotal = rooms.reduce((sum, room) => sum + room.plan.stockTiles, 0);
  const pieces = [];
  const refs = new Map();
  for (const room of rooms) {
    for (const cell of room.plan.cells) {
      if (cell.full) continue;
      const number = pieces.length + 1;
      pieces.push({ number, w: cell.w, h: cell.h, full: false, rotatable: allowRotation });
      refs.set(number, { roomId: room.roomId, roomName: room.name, cellNumber: cell.number, pieceId: room.plan.pieces.find((piece) => piece.sourceCellId === cell.id)?.id ?? null });
    }
  }
  const fullByRoom = new Map(rooms.map((room) => [room.roomId, room.plan.fullCount]));
  const fullTotal = [...fullByRoom.values()].reduce((a, b) => a + b, 0);

  const independent = () => ({
    method: "independent",
    pooledStockTiles: independentTotal,
    independentStockTiles: independentTotal,
    rooms: rooms.map((room) => ({
      roomId: room.roomId, name: room.name, fullTiles: room.plan.fullCount, tilesOpenedForCuts: room.plan.stockTiles - room.plan.fullCount,
      purchasedForRoom: room.plan.stockTiles, cutsFromOtherRooms: 0, cutsSuppliedToOtherRooms: 0,
    })),
    tiles: [], reuses: [], offcuts: [],
  });
  if (!pieces.length) return { ...independent(), method: "no-cuts" };

  const nested = nestPieces(pieces, tileWidth, tileLength, kerf, { allowRotation });
  if (nested.error) return { ...independent(), note: nested.error };
  const pooledTotal = fullTotal + nested.stockTiles;
  if (pooledTotal > independentTotal) return { ...independent(), note: "Pooling the cuts did not use fewer tiles than planning each room alone, so each room keeps its own result." };

  const placementOwner = new Map();
  const tiles = [];
  const reuses = [];
  const offcuts = [];
  const opened = new Map(rooms.map((room) => [room.roomId, 0]));
  const received = new Map(rooms.map((room) => [room.roomId, 0]));
  const supplied = new Map(rooms.map((room) => [room.roomId, 0]));
  nested.sheets.forEach((sheet, index) => {
    const tileId = `T${index + 1}`;
    const first = refs.get(sheet.placements[0].number);
    opened.set(first.roomId, opened.get(first.roomId) + 1);
    const tile = { tileId, openedForRoomId: first.roomId, openedForRoom: first.roomName, placements: [] };
    sheet.placements.forEach((placement, order) => {
      const ref = refs.get(placement.number);
      const piece = pieces[placement.number - 1];
      const entry = { ...ref, x: placement.x, y: placement.y, width: placement.width, height: placement.height, rotated: placement.rotated, pieceW: piece.w, pieceH: piece.h };
      tile.placements.push(entry);
      placementOwner.set(placement.number, tileId);
      if (order > 0) {
        const crossRoom = ref.roomId !== first.roomId;
        if (crossRoom) { received.set(ref.roomId, received.get(ref.roomId) + 1); supplied.set(first.roomId, supplied.get(first.roomId) + 1); }
        reuses.push({ tileId, sourceRoomId: first.roomId, sourceRoom: first.roomName, targetRoomId: ref.roomId, targetRoom: ref.roomName, crossRoom, pieceId: ref.pieceId, cutW: piece.w, cutH: piece.h, x: placement.x, y: placement.y });
      }
    });
    tiles.push(tile);
    sheet.free.forEach((free, freeIndex) => {
      const area = free.w * free.h;
      if (area <= EPSILON) return;
      const usable = free.w + EPSILON >= MIN_REMNANT_SIDE && free.h + EPSILON >= MIN_REMNANT_SIDE;
      offcuts.push({
        id: `${tileId}-O${freeIndex + 1}`, sourceTileId: tileId, sourceRoomId: first.roomId, sourceRoom: first.roomName, x: free.x, y: free.y, w: free.w, h: free.h, areaMm2: area,
        status: usable ? "remaining" : "discarded",
        reason: usable ? `A ${MIN_REMNANT_SIDE} mm square fits; not needed by any cut in this job.` : `Narrower than ${MIN_REMNANT_SIDE} mm on a side; too small to cut from.`,
      });
    });
  });
  return {
    method: "pooled",
    pooledStockTiles: pooledTotal,
    independentStockTiles: independentTotal,
    rooms: rooms.map((room) => ({
      roomId: room.roomId, name: room.name, fullTiles: room.plan.fullCount, tilesOpenedForCuts: opened.get(room.roomId),
      purchasedForRoom: room.plan.fullCount + opened.get(room.roomId), cutsFromOtherRooms: received.get(room.roomId), cutsSuppliedToOtherRooms: supplied.get(room.roomId),
    })),
    tiles, reuses, offcuts,
  };
}

/**
 * Independent check of a pooled allocation (does not trust the packer): every cut placed once, every placement
 * inside its tile, no two placements on a tile overlap, each placement at least as large as its piece plus kerf
 * on cut sides, and room totals add up to the group total.
 */
export function auditPool(pool, { rooms, tileWidth, tileLength, kerf = 0 }) {
  const problems = [];
  const expectedCuts = rooms.reduce((sum, room) => sum + room.plan.cells.filter((cell) => !cell.full).length, 0);
  if (pool.method === "pooled") {
    const placements = pool.tiles.flatMap((tile) => tile.placements.map((p) => ({ ...p, tileId: tile.tileId })));
    if (placements.length !== expectedCuts) problems.push(`${placements.length} placements for ${expectedCuts} cuts.`);
    const seen = new Set();
    for (const p of placements) {
      const key = `${p.roomId}:${p.cellNumber}`;
      if (seen.has(key)) problems.push(`Cut ${key} is placed twice.`);
      seen.add(key);
      if (p.x < -EPSILON || p.y < -EPSILON || p.x + p.width > tileWidth + EPSILON || p.y + p.height > tileLength + EPSILON) problems.push(`Cut ${key} leaves tile ${p.tileId}.`);
      const needW = p.rotated ? p.pieceH : p.pieceW;
      const needH = p.rotated ? p.pieceW : p.pieceH;
      if (p.width + EPSILON < needW || p.height + EPSILON < needH) problems.push(`Cut ${key} does not fit its slot.`);
      const wantW = needW >= tileWidth - EPSILON ? needW : Math.min(tileWidth, needW + kerf);
      const wantH = needH >= tileLength - EPSILON ? needH : Math.min(tileLength, needH + kerf);
      if (p.width + EPSILON < wantW || p.height + EPSILON < wantH) problems.push(`Cut ${key} has no saw allowance.`);
    }
    for (const tile of pool.tiles) {
      const list = tile.placements;
      for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i]; const b = list[j];
        if (a.x < b.x + b.width - EPSILON && b.x < a.x + a.width - EPSILON && a.y < b.y + b.height - EPSILON && b.y < a.y + a.height - EPSILON) problems.push(`Cuts overlap on ${tile.tileId}.`);
      }
    }
    for (const o of pool.offcuts) {
      const tile = pool.tiles.find((t) => t.tileId === o.sourceTileId);
      for (const p of tile.placements) {
        if (o.x < p.x + p.width - EPSILON && p.x < o.x + o.w - EPSILON && o.y < p.y + p.height - EPSILON && p.y < o.y + o.h - EPSILON) problems.push(`Offcut ${o.id} overlaps an allocated cut.`);
      }
    }
  }
  const sum = pool.rooms.reduce((s, r) => s + r.purchasedForRoom, 0);
  if (sum !== pool.pooledStockTiles) problems.push(`Rooms add to ${sum}, group total is ${pool.pooledStockTiles}.`);
  return { ok: problems.length === 0, problems };
}
