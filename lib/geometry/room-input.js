// Turn site measurements into a room outline in millimetres.

const round01 = (value) => Math.round(value * 10) / 10;

function toOrigin(points) {
  const minX = Math.min(...points.map(([x]) => x));
  const minY = Math.min(...points.map(([, y]) => y));
  return points.map(([x, y]) => [round01(x - minX), round01(y - minY)]);
}

/**
 * Scale a traced outline from one wall of known length, keeping the drawing's proportions.
 * `points` are in image pixels; `edgeIndex` is the wall from point i to point i + 1.
 */
export function scaleTracedOutline(points, edgeIndex, realLengthMm) {
  if (!Array.isArray(points) || points.length < 3) throw new Error("Trace at least three outline points first.");
  const start = points[edgeIndex];
  const end = points[(edgeIndex + 1) % points.length];
  if (!start || !end) throw new Error("Choose one of the traced walls.");
  const drawnLength = Math.hypot(end[0] - start[0], end[1] - start[1]);
  const length = Number(realLengthMm);
  if (!(length > 0)) throw new Error("Enter the measured length of the chosen wall in millimetres.");
  if (!(drawnLength > 0)) throw new Error("The chosen wall has no length in the trace.");
  const scale = length / drawnLength;
  return toOrigin(points.map(([x, y]) => [x * scale, y * scale]));
}

const TURN = { L: -1, R: 1 };
// Clockwise on screen (y down): east, south, west, north.
const DIRECTIONS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/**
 * Build a right-angled outline from wall lengths read off a laser measure, walking the room.
 * Format: "4000 R 3000 R 1500 L 1000 R 2500 R 4000"; the first wall runs to the right.
 * The last wall must bring the walk back to the start (within `toleranceMm`).
 */
export function outlineFromWallWalk(text, toleranceMm = 20) {
  const tokens = String(text).trim().toUpperCase().split(/[\s,]+/).filter(Boolean);
  if (tokens.length < 7 || tokens.length % 2 === 0) {
    throw new Error("Enter at least four wall lengths with a turn (L or R) between each, for example: 4000 R 3000 R 4000 R 3000.");
  }
  let heading = 0;
  let position = [0, 0];
  const points = [position];
  for (let index = 0; index < tokens.length; index += 2) {
    const length = Number(tokens[index]);
    if (!(length > 0)) throw new Error(`"${tokens[index]}" is not a wall length in millimetres.`);
    const [dx, dy] = DIRECTIONS[heading];
    position = [position[0] + dx * length, position[1] + dy * length];
    points.push(position);
    if (index + 1 < tokens.length) {
      const turn = TURN[tokens[index + 1]];
      if (!turn) throw new Error(`Use L or R between walls, not "${tokens[index + 1]}".`);
      heading = (heading + turn + 4) % 4;
    }
  }
  const gap = Math.hypot(position[0], position[1]);
  if (gap > toleranceMm) {
    throw new Error(`The walls do not close: the last wall ends ${Math.round(gap)} mm from the start. Check the lengths and turns.`);
  }
  points.pop();
  return { boundary: toOrigin(points), closingGapMm: round01(gap) };
}
