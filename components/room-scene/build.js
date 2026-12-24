// Geometry for the 3D room. Plan coordinates are millimetres with y running
// down the 2D plan; the scene uses metres, with plan x -> world x and plan
// y -> world z, centred on the room's bounding box. Every tile outline comes
// straight from the layout engine's piece geometry, so the 3D floor shows
// exactly the pieces, cuts and grout joints that the plan computed.
import * as THREE from "three";
import polygonClipping from "polygon-clipping";
import { getRoomGeometryZones } from "../../lib/geometry/room.js";

export const SLAB_BOTTOM = -0.16;
export const GROUT_TOP = 0.0082;
export const TILE_TOP = 0.01;
export const WALL_HEIGHT = 2.7;
export const DOOR_HEIGHT = 2.1;
export const WALL_THICKNESS = 0.14;
const BEVEL = 0.0016;
const TEXTURE_SPAN_M = 1.2;

const openRing = (ring) => (ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? ring.slice(0, -1) : ring);

function signedArea(ring) {
  let area = 0;
  for (let index = 0; index < ring.length; index += 1) {
    const [x1, y1] = ring[index];
    const [x2, y2] = ring[(index + 1) % ring.length];
    area += x1 * y2 - x2 * y1;
  }
  return area / 2;
}

function pointInRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInMultiPolygon(point, multiPolygon) {
  return multiPolygon.some((polygon) => pointInRing(point, polygon[0]) && !polygon.slice(1).some((hole) => pointInRing(point, hole)));
}

/** Per-edge unit normals pointing toward the solid side of a ring (inside for an outer ring). */
function edgeNormals(ring, solidInside) {
  const sign = Math.sign(signedArea(ring)) * (solidInside ? 1 : -1);
  return ring.map((point, index) => {
    const next = ring[(index + 1) % ring.length];
    const dx = next[0] - point[0];
    const dy = next[1] - point[1];
    const length = Math.hypot(dx, dy) || 1;
    return [(-dy / length) * sign, (dx / length) * sign];
  });
}

/** Offset of each vertex along the mitred bisector of its two edge normals. */
function miterOffsets(ring, normals, distance) {
  return ring.map((point, index) => {
    const before = normals[(index - 1 + ring.length) % ring.length];
    const after = normals[index];
    let mx = before[0] + after[0];
    let my = before[1] + after[1];
    const length = Math.hypot(mx, my);
    if (length < 1e-6) return [point[0] + after[0] * distance, point[1] + after[1] * distance];
    mx /= length;
    my /= length;
    const scale = Math.min(4, 1 / Math.max(0.25, mx * after[0] + my * after[1]));
    return [point[0] + mx * distance * scale, point[1] + my * distance * scale];
  });
}

/** Collects flat-shaded, correctly wound triangles into one indexed geometry. */
class MeshWriter {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.indices = [];
  }

  get vertexCount() {
    return this.positions.length / 3;
  }

  vertex(position, normal, uv) {
    this.positions.push(position[0], position[1], position[2]);
    this.normals.push(normal[0], normal[1], normal[2]);
    this.uvs.push(uv[0], uv[1]);
    return this.vertexCount - 1;
  }

  // Triangles are wound so their face normal agrees with `normal`.
  polygon(points, normal, uvOf, triangles) {
    const base = this.vertexCount;
    for (const point of points) this.vertex(point, normal, uvOf(point));
    for (const [a, b, c] of triangles) {
      const pa = points[a];
      const ab = [points[b][0] - pa[0], points[b][1] - pa[1], points[b][2] - pa[2]];
      const ac = [points[c][0] - pa[0], points[c][1] - pa[1], points[c][2] - pa[2]];
      const facing = (ab[1] * ac[2] - ab[2] * ac[1]) * normal[0] + (ab[2] * ac[0] - ab[0] * ac[2]) * normal[1] + (ab[0] * ac[1] - ab[1] * ac[0]) * normal[2];
      if (facing >= 0) this.indices.push(base + a, base + b, base + c);
      else this.indices.push(base + a, base + c, base + b);
    }
  }

  quad(points, normal, uvOf) {
    this.polygon(points, normal, uvOf, [[0, 1, 2], [0, 2, 3]]);
  }

  geometry() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setIndex(this.vertexCount > 65535 ? new THREE.Uint32BufferAttribute(this.indices, 1) : new THREE.Uint16BufferAttribute(this.indices, 1));
    return geometry;
  }
}

function pieceSeed(number) {
  let h = Math.imul(number + 1, 2654435761);
  h ^= h >>> 15;
  return [((h >>> 0) % 997) / 997, ((Math.imul(h, 2246822519) >>> 0) % 991) / 991];
}

/** Write one tile piece (polygon with optional holes) as a slab with a softened top edge. */
function writeTilePiece(writer, rings, number, textureAngle) {
  const [offsetU, offsetV] = pieceSeed(number);
  const cos = Math.cos(textureAngle);
  const sin = Math.sin(textureAngle);
  const uvOf = ([x, , z]) => [(x * cos + z * sin) / TEXTURE_SPAN_M + offsetU, (-x * sin + z * cos) / TEXTURE_SPAN_M + offsetV];
  const shortestEdge = Math.min(...rings.flatMap((ring) => ring.map((point, index) => Math.hypot(ring[(index + 1) % ring.length][0] - point[0], ring[(index + 1) % ring.length][1] - point[1]))));
  const bevel = shortestEdge > BEVEL * 6 ? BEVEL : 0;
  const tops = rings.map((ring, index) => (bevel ? miterOffsets(ring, edgeNormals(ring, index === 0), bevel) : ring));

  const contour = tops[0].map(([x, z]) => new THREE.Vector2(x, z));
  const holes = tops.slice(1).map((ring) => ring.map(([x, z]) => new THREE.Vector2(x, z)));
  const triangles = THREE.ShapeUtils.triangulateShape(contour, holes);
  writer.polygon(tops.flat().map(([x, z]) => [x, TILE_TOP, z]), [0, 1, 0], uvOf, triangles);

  const shoulder = TILE_TOP - bevel;
  rings.forEach((ring, ringIndex) => {
    const outward = edgeNormals(ring, ringIndex === 0).map(([x, z]) => [-x, -z]);
    const top = tops[ringIndex];
    ring.forEach((point, index) => {
      const next = (index + 1) % ring.length;
      const [nx, nz] = outward[index];
      if (bevel) {
        const length = Math.SQRT2;
        writer.quad([
          [point[0], shoulder, point[1]], [ring[next][0], shoulder, ring[next][1]],
          [top[next][0], TILE_TOP, top[next][1]], [top[index][0], TILE_TOP, top[index][1]],
        ], [nx / length, 1 / length, nz / length], uvOf);
      }
      writer.quad([
        [point[0], GROUT_TOP - 0.001, point[1]], [ring[next][0], GROUT_TOP - 0.001, ring[next][1]],
        [ring[next][0], shoulder, ring[next][1]], [point[0], shoulder, point[1]],
      ], [nx, 0, nz], uvOf);
    });
  });
}

/** Convert plan millimetres to centred world metres. */
export function createProjector(plan) {
  const bounds = plan.bounds || { minX: 0, minY: 0 };
  const width = plan.roomWidth / 1000;
  const length = plan.roomLength / 1000;
  return {
    width,
    length,
    point: ([x, y]) => [(x - bounds.minX) / 1000 - width / 2, (y - bounds.minY) / 1000 - length / 2],
  };
}

function piecePolygons(piece, project) {
  const polygons = piece.geometry?.length
    ? piece.geometry
    : [[[[piece.x, piece.y], [piece.x + piece.w, piece.y], [piece.x + piece.w, piece.y + piece.h], [piece.x, piece.y + piece.h]]]];
  return polygons.map((polygon) => polygon.map((ring) => openRing(ring).map(project)));
}

/**
 * All tiles in one draw call. Returns the merged geometry plus, per piece,
 * its vertex range (for tinting) and outline (for picking and highlights).
 */
export function buildTiles(plan, project) {
  const writer = new MeshWriter();
  const textureAngle = plan.pattern === "diagonal" || plan.pattern === "diagonal-half-offset" ? Math.PI / 4 : 0;
  const records = [];
  for (const piece of plan.pieces) {
    const start = writer.vertexCount;
    const polygons = piecePolygons(piece, project.point);
    for (const rings of polygons) writeTilePiece(writer, rings, piece.number, textureAngle);
    const xs = polygons.flatMap((rings) => rings[0].map((point) => point[0]));
    const zs = polygons.flatMap((rings) => rings[0].map((point) => point[1]));
    records.push({
      piece,
      polygons,
      start,
      count: writer.vertexCount - start,
      box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)],
    });
  }
  const geometry = writer.geometry();
  const joints = jointLines(records, (plan.grout || 0) / 2000);
  const colors = new Float32Array(writer.vertexCount * 3).fill(1);
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();
  return { geometry, joints, records, textureAngle };
}

/**
 * Joint centre-lines, drawn as one-pixel lines just above the tiles. A real
 * 2-3 mm joint is narrower than a pixel at room scale and breaks up into dots,
 * so these keep the joint pattern legible from a distance.
 */
function jointLines(records, halfJoint) {
  const segments = [];
  const y = TILE_TOP + 0.0003;
  for (const record of records) {
    for (const rings of record.polygons) {
      rings.forEach((ring, ringIndex) => {
        const normals = edgeNormals(ring, ringIndex === 0);
        ring.forEach((point, index) => {
          const next = ring[(index + 1) % ring.length];
          const [nx, nz] = normals[index];
          segments.push(point[0] - nx * halfJoint, y, point[1] - nz * halfJoint, next[0] - nx * halfJoint, y, next[1] - nz * halfJoint);
        });
      });
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(segments, 3));
  return geometry;
}

/** A stand-alone copy of one piece, used for hover and selection highlights. */
export function buildPieceHighlight(record, textureAngle) {
  const writer = new MeshWriter();
  for (const rings of record.polygons) writeTilePiece(writer, rings, record.piece.number, textureAngle);
  const outline = new THREE.BufferGeometry();
  const segments = [];
  for (const rings of record.polygons) {
    for (const ring of rings) {
      ring.forEach((point, index) => {
        const next = ring[(index + 1) % ring.length];
        segments.push(point[0], TILE_TOP + 0.0015, point[1], next[0], TILE_TOP + 0.0015, next[1]);
      });
    }
  }
  outline.setAttribute("position", new THREE.Float32BufferAttribute(segments, 3));
  return { fill: writer.geometry(), outline };
}

/** Uniform grid over piece bounding boxes; picking is a ray-plane hit plus point-in-polygon. */
export function createPieceIndex(records, project) {
  const cell = Math.max(0.25, Math.sqrt((project.width * project.length) / Math.max(1, records.length)) * 2);
  const minX = -project.width / 2;
  const minZ = -project.length / 2;
  const buckets = new Map();
  const key = (column, row) => `${column}:${row}`;
  records.forEach((record, index) => {
    const [x0, z0, x1, z1] = record.box;
    for (let column = Math.floor((x0 - minX) / cell); column <= Math.floor((x1 - minX) / cell); column += 1) {
      for (let row = Math.floor((z0 - minZ) / cell); row <= Math.floor((z1 - minZ) / cell); row += 1) {
        const bucket = buckets.get(key(column, row)) || [];
        bucket.push(index);
        buckets.set(key(column, row), bucket);
      }
    }
  });
  return (x, z) => {
    const bucket = buckets.get(key(Math.floor((x - minX) / cell), Math.floor((z - minZ) / cell))) || [];
    for (const index of bucket) {
      const record = records[index];
      const [x0, z0, x1, z1] = record.box;
      if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      if (pointInMultiPolygon([x, z], record.polygons)) return record;
    }
    return null;
  };
}

function roomOutline(plan) {
  if (plan.geometryMode && plan.roomGeometry) {
    const zones = getRoomGeometryZones(plan.roomGeometry);
    const union = polygonClipping.union(...zones.map((zone) => [zone.boundary]));
    return {
      outline: union.map((polygon) => polygon.map(openRing)),
      openings: zones.flatMap((zone) => zone.openings || []).map((item) => openRing(item.boundary)),
      obstacles: zones.flatMap((zone) => zone.obstacles || []).map((item) => openRing(item.boundary)),
      doors: zones.flatMap((zone) => zone.accessPoints || []).map((item) => item.segment),
    };
  }
  const width = plan.roomWidth;
  const length = plan.roomLength;
  return { outline: [[[[0, 0], [width, 0], [width, length], [0, length]]]], openings: [], obstacles: [], doors: [] };
}

/** Door intervals along an edge, as sorted [start, end] fractions. */
function doorIntervals(a, b, doors) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const lengthSquared = dx * dx + dz * dz;
  const intervals = [];
  for (const [start, end] of doors) {
    const along = (point) => ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / lengthSquared;
    const off = (point) => Math.abs((point[0] - a[0]) * dz - (point[1] - a[1]) * dx) / Math.sqrt(lengthSquared);
    if (off(start) > 0.002 || off(end) > 0.002) continue;
    const t0 = Math.max(0, Math.min(along(start), along(end)));
    const t1 = Math.min(1, Math.max(along(start), along(end)));
    if (t1 - t0 > 1e-4) intervals.push([t0, t1]);
  }
  return intervals.sort((first, second) => first[0] - second[0]);
}

/**
 * Bands along every outline edge: walls on the outside, skirting and contact
 * shading on the inside. Door intervals split the bands with square ends.
 */
function edgeBands(ring, solidInside, distance, doors) {
  const normals = edgeNormals(ring, solidInside);
  const mitred = miterOffsets(ring, normals, distance);
  const bands = [];
  ring.forEach((a, index) => {
    const nextIndex = (index + 1) % ring.length;
    const b = ring[nextIndex];
    const [nx, nz] = normals[index];
    const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const straight = (point) => [point[0] + nx * distance, point[1] + nz * distance];
    const gaps = doorIntervals(a, b, doors);
    let cursor = 0;
    const pushBand = (t0, t1, door) => {
      if (t1 - t0 < 1e-5) return;
      const p0 = at(t0);
      const p1 = at(t1);
      const q0 = t0 === 0 && !door ? mitred[index] : straight(p0);
      const q1 = t1 === 1 && !door ? mitred[nextIndex] : straight(p1);
      bands.push({ edge: index, door, quad: [p0, p1, q1, q0], normal: [nx, nz], center: [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2] });
    };
    for (const [t0, t1] of gaps) {
      pushBand(cursor, t0, false);
      pushBand(t0, t1, true);
      cursor = Math.max(cursor, t1);
    }
    pushBand(cursor, 1, false);
  });
  return bands;
}

/** A vertical prism from y = 0 to y = 1, so walls can be raised and lowered by scaling. */
function writePrism(writer, ring) {
  const uvOf = ([x, y, z]) => [x + z, y];
  const triangles = THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), []);
  const capStart = writer.indices.length;
  writer.polygon(ring.map(([x, z]) => [x, 1, z]), [0, 1, 0], uvOf, triangles);
  const capCount = writer.indices.length - capStart;
  const outward = edgeNormals(ring, true).map(([x, z]) => [-x, -z]);
  ring.forEach((point, index) => {
    const next = ring[(index + 1) % ring.length];
    writer.quad([[point[0], 0, point[1]], [next[0], 0, next[1]], [next[0], 1, next[1]], [point[0], 1, point[1]]], [outward[index][0], 0, outward[index][1]], uvOf);
  });
  return capCount;
}

/** Prism geometry with group 0 = top cap (section colour) and group 1 = sides (plaster). */
function prismGeometry(ring) {
  const writer = new MeshWriter();
  const capCount = writePrism(writer, ring);
  const geometry = writer.geometry();
  geometry.addGroup(0, capCount, 0);
  geometry.addGroup(capCount, writer.indices.length - capCount, 1);
  return geometry;
}

function flatGeometry(polygons, y, uvScale = 1, normalY = 1) {
  const writer = new MeshWriter();
  for (const rings of polygons) {
    const triangles = THREE.ShapeUtils.triangulateShape(rings[0].map(([x, z]) => new THREE.Vector2(x, z)), rings.slice(1).map((ring) => ring.map(([x, z]) => new THREE.Vector2(x, z))));
    writer.polygon(rings.flat().map(([x, z]) => [x, y, z]), [0, normalY, 0], ([x, , z]) => [x * uvScale, z * uvScale], triangles);
  }
  return writer.geometry();
}

/** The floor bed (grout surface on top, section on the sides), walls, columns, skirting and contact shading. */
export function buildRoomShell(plan, project) {
  const { outline, openings, obstacles, doors } = roomOutline(plan);
  const toWorldRing = (ring) => ring.map(project.point);
  const floor = outline.map((polygon) => polygon.map(toWorldRing));
  const openingRings = openings.map(toWorldRing);
  const obstacleRings = obstacles.map(toWorldRing);
  const doorSegments = doors.map((segment) => segment.map(project.point));
  const bed = openingRings.length
    ? polygonClipping.difference(floor, ...openingRings.map((ring) => [[...ring, ring[0]]])).map((polygon) => polygon.map(openRing))
    : floor;

  // Floor bed: grout-coloured top, section-coloured sides.
  const bedWriter = new MeshWriter();
  const bedCapStart = bedWriter.indices.length;
  for (const rings of bed) {
    const triangles = THREE.ShapeUtils.triangulateShape(rings[0].map(([x, z]) => new THREE.Vector2(x, z)), rings.slice(1).map((ring) => ring.map(([x, z]) => new THREE.Vector2(x, z))));
    bedWriter.polygon(rings.flat().map(([x, z]) => [x, GROUT_TOP, z]), [0, 1, 0], ([x, , z]) => [x, z], triangles);
  }
  const bedCapCount = bedWriter.indices.length - bedCapStart;
  for (const rings of bed) {
    rings.forEach((ring, ringIndex) => {
      const outward = edgeNormals(ring, ringIndex === 0).map(([x, z]) => [-x, -z]);
      ring.forEach((point, index) => {
        const next = ring[(index + 1) % ring.length];
        bedWriter.quad([[point[0], SLAB_BOTTOM, point[1]], [next[0], SLAB_BOTTOM, next[1]], [next[0], GROUT_TOP, next[1]], [point[0], GROUT_TOP, point[1]]], [outward[index][0], 0, outward[index][1]], ([x, y, z]) => [x + z, y]);
      });
    });
  }
  const bedGeometry = bedWriter.geometry();
  bedGeometry.addGroup(0, bedCapCount, 0);
  bedGeometry.addGroup(bedCapCount, bedWriter.indices.length - bedCapCount, 1);

  const walls = [];
  const skirting = new MeshWriter();
  const shade = new MeshWriter();
  const addInsideBands = (ring, solidInside, gaps) => {
    for (const band of edgeBands(ring, solidInside, 0.012, gaps)) {
      if (band.door) continue;
      const [p0, p1, q1, q0] = band.quad;
      const ring2 = [p0, p1, q1, q0];
      const start = skirting.vertexCount;
      writePrism(skirting, ring2);
      for (let index = start; index < skirting.vertexCount; index += 1) {
        skirting.positions[index * 3 + 1] = TILE_TOP + skirting.positions[index * 3 + 1] * 0.075;
      }
    }
    for (const band of edgeBands(ring, solidInside, 0.42, gaps)) {
      if (band.door) continue;
      const [p0, p1, q1, q0] = band.quad;
      const y = TILE_TOP + 0.0006;
      shade.quad([[p0[0], y, p0[1]], [p1[0], y, p1[1]], [q1[0], y, q1[1]], [q0[0], y, q0[1]]], [0, 1, 0], ([x, , z]) => {
        const distance = Math.abs((x - p0[0]) * band.normal[0] + (z - p0[1]) * band.normal[1]);
        return [0.5, distance / 0.42];
      });
    }
  };

  for (const polygon of floor) {
    polygon.forEach((ring, ringIndex) => {
      const solidInside = ringIndex === 0;
      const byEdge = new Map();
      for (const band of edgeBands(ring, !solidInside, WALL_THICKNESS, doorSegments)) {
        const group = byEdge.get(band.edge) || { normal: band.normal, center: [0, 0], parts: [], length: 0 };
        const length = Math.hypot(band.quad[1][0] - band.quad[0][0], band.quad[1][1] - band.quad[0][1]);
        group.center = [group.center[0] + band.center[0] * length, group.center[1] + band.center[1] * length];
        group.length += length;
        group.parts.push({ geometry: prismGeometry(band.quad), door: band.door });
        byEdge.set(band.edge, group);
      }
      for (const group of byEdge.values()) {
        // `normal` points from the floor toward the outside of this wall.
        group.center = [group.center[0] / group.length, group.center[1] / group.length];
        walls.push(group);
      }
      addInsideBands(ring, solidInside, doorSegments);
    });
  }
  const columns = obstacleRings.map((ring) => prismGeometry(ring));
  for (const ring of obstacleRings) addInsideBands(ring, false, []);

  const voids = openingRings.length ? flatGeometry(openingRings.map((ring) => [ring]), SLAB_BOTTOM + 0.02) : null;
  const shadeGeometry = shade.geometry();
  return {
    floor,
    bedGeometry,
    walls,
    columns,
    skirtingGeometry: skirting.geometry(),
    shadeGeometry,
    voids,
  };
}
