import { planRoom, STRATEGIES, ALGORITHM_VERSION } from "./room-layout.js";
import { poolGroup, auditPool } from "./pool.js";
import { SPARE_RECOMMENDATION_PLACEHOLDER } from "../business/defaults.js";

export { ALGORITHM_VERSION, STRATEGIES };

/** Pattern layouts the cross-room pool understands: every one that produces grid cells. Herringbone is planned room by room. */
export const POOLING_UNSUPPORTED_PATTERNS = Object.freeze(["herringbone"]);

/**
 * Repair-spare suggestion for one material group: PLACEHOLDER policy (see defaults.js), a suggestion the seller edits.
 * Kept apart from the installation requirement and from the breakage allowance.
 */
export function recommendSpareTiles(installedTiles, policy = SPARE_RECOMMENDATION_PLACEHOLDER) {
  if (!(installedTiles > 0)) return 0;
  return Math.max(policy.minimumTiles, Math.ceil((installedTiles * policy.percent) / 100));
}

const groupKeyOf = (room, tileSides) => `${room.productId}|${tileSides}`;

/**
 * Plan a whole job for one strategy. Pure and deterministic; throws nothing for bad rooms, it reports them.
 *   rooms:    [{ id, name, widthMm, lengthMm, productId }]
 *   products: { [id]: { widthMm, heightMm, name, code } }  stock tile size in the tile's own frame
 *   assumptions: { pattern, groutMm, kerfMm, orientation }
 * Rooms are grouped by tile product and stock-tile frame; only rooms in the same group share offcuts.
 * Returns { ok, errors, groups, rooms, requiredTilesByProduct } where requiredTiles is the geometric
 * installation requirement (full tiles plus tiles opened for cuts, after offcut reuse). Breakage and repair
 * spares are added later, outside this optimisation.
 */
export function planJob({ rooms, products, assumptions = {}, strategy = "balanced", isCancelled = () => false, onRoomPlanned = () => {} }) {
  const errors = [];
  const planned = [];
  const settings = { grout: Number(assumptions.groutMm ?? 3), kerf: Number(assumptions.kerfMm ?? 3), pattern: assumptions.pattern || "straight", orientation: assumptions.orientation || "standard" };
  for (const room of rooms) {
    if (isCancelled()) return { ok: false, cancelled: true, errors: ["Cancelled."] };
    const product = products[room.productId];
    if (!product) { errors.push(`${room.name}: choose a tile.`); continue; }
    const result = planRoom({ widthMm: room.widthMm, lengthMm: room.lengthMm, geometry: room.geometry || null, tile: { widthMm: product.widthMm, heightMm: product.heightMm }, ...settings, strategy });
    if (!result.ok) { errors.push(`${room.name}: ${result.error}`); continue; }
    if (!result.validation.ok) { errors.push(`${room.name}: the layout failed validation (${result.validation.reasons.join(" ")}).`); continue; }
    planned.push({ room, product, result });
    onRoomPlanned(planned.length, rooms.length);
  }
  if (errors.length) return { ok: false, errors };

  const byGroup = new Map();
  for (const entry of planned) {
    const frame = `${entry.result.plan.tileWidth}x${entry.result.plan.tileLength}`;
    const key = groupKeyOf(entry.room, frame);
    if (!byGroup.has(key)) byGroup.set(key, { key, productId: entry.room.productId, product: entry.product, frame, entries: [] });
    byGroup.get(key).entries.push(entry);
  }

  const groups = [];
  const roomsOut = [];
  for (const group of byGroup.values()) {
    const first = group.entries[0].result.plan;
    const canPool = !POOLING_UNSUPPORTED_PATTERNS.includes(settings.pattern) && group.entries.every((entry) => entry.result.plan.cells?.length);
    const poolRooms = group.entries.map((entry) => ({ roomId: entry.room.id, name: entry.room.name, plan: entry.result.plan }));
    const pool = canPool
      ? poolGroup({ rooms: poolRooms, tileWidth: first.tileWidth, tileLength: first.tileLength, kerf: settings.kerf })
      : { method: "independent", note: "This pattern is planned room by room.", pooledStockTiles: poolRooms.reduce((s, r) => s + r.plan.stockTiles, 0), independentStockTiles: poolRooms.reduce((s, r) => s + r.plan.stockTiles, 0), tiles: [], reuses: [], offcuts: [], rooms: poolRooms.map((r) => ({ roomId: r.roomId, name: r.name, fullTiles: r.plan.fullCount, tilesOpenedForCuts: r.plan.stockTiles - r.plan.fullCount, purchasedForRoom: r.plan.stockTiles, cutsFromOtherRooms: 0, cutsSuppliedToOtherRooms: 0 })) };
    const audit = auditPool(pool, { rooms: poolRooms, tileWidth: first.tileWidth, tileLength: first.tileLength, kerf: settings.kerf });
    if (!audit.ok) return { ok: false, errors: [`Offcut allocation failed its own check: ${audit.problems[0]}`] };
    const lowerBound = group.entries.reduce((sum, entry) => sum + (entry.result.areaLowerBoundTiles || 0), 0);
    groups.push({
      key: group.key, productId: group.productId, productName: group.product.name, productCode: group.product.code,
      tileSides: { widthMm: first.tileWidth, heightMm: first.tileLength }, pool, audit,
      requiredTiles: pool.pooledStockTiles, independentTiles: pool.independentStockTiles, areaLowerBoundTiles: lowerBound,
      roomIds: group.entries.map((entry) => entry.room.id),
    });
    for (const entry of group.entries) {
      const row = pool.rooms.find((r) => r.roomId === entry.room.id);
      roomsOut.push({
        id: entry.room.id, name: entry.room.name, productId: entry.room.productId, groupKey: group.key,
        widthMm: entry.room.widthMm, lengthMm: entry.room.lengthMm, areaM2: entry.result.validation.roomAreaMm2 / 1_000_000, irregular: Boolean(entry.room.geometry),
        standaloneTiles: entry.result.standaloneStockTiles, fullTiles: row.fullTiles, cutPieces: entry.result.cutPieces, smallestCutMm: entry.result.smallestCutMm,
        purchasedForRoom: row.purchasedForRoom, cutsFromOtherRooms: row.cutsFromOtherRooms, cutsSuppliedToOtherRooms: row.cutsSuppliedToOtherRooms,
        origin: entry.result.origin, validation: entry.result.validation, plan: entry.result.plan,
      });
    }
  }
  // Keep the caller's room order.
  const order = new Map(rooms.map((room, index) => [room.id, index]));
  roomsOut.sort((a, b) => order.get(a.id) - order.get(b.id));
  return { ok: true, errors: [], strategy, algorithmVersion: ALGORITHM_VERSION, settings, groups, rooms: roomsOut };
}

/** Both strategies for the same job, each planned as a whole job (never one strategy for one room and another for another). */
export function compareStrategies(args) {
  const out = {};
  for (const id of Object.keys(STRATEGIES)) {
    out[id] = planJob({ ...args, strategy: id });
    if (!out[id].ok) return { ok: false, errors: out[id].errors, cancelled: out[id].cancelled };
  }
  return { ok: true, ...out };
}
