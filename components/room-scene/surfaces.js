// Procedural, tileable surface maps for the 3D room. Nothing is downloaded:
// every map is drawn once per finish into a canvas and cached for the session.
import * as THREE from "three";

const TAU = Math.PI * 2;

function hash(x, y, seed) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Value noise on a lattice that wraps every `period` cells, so maps tile seamlessly.
function noise(x, y, period, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash(x0, y0, seed);
  const b = hash(x1, y0, seed);
  const c = hash(x0, y1, seed);
  const d = hash(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(u, v, base, octaves, seed) {
  let sum = 0;
  let amplitude = 0.5;
  let norm = 0;
  let frequency = base;
  for (let octave = 0; octave < octaves; octave += 1) {
    sum += amplitude * noise(u * frequency, v * frequency, frequency, seed + octave * 31);
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }
  return sum / norm;
}

const rgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smooth = (edge0, edge1, x) => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/**
 * Finishes are visual presets only: the layout data carries no tile colour or
 * texture, so these never change dimensions, counts or cuts.
 */
export const FINISHES = [
  {
    id: "porcelain",
    label: "Porcelain",
    swatch: "#E9EEEA",
    grout: "#9EA6A1",
    roughness: 0.34,
    normalScale: 0.18,
    pixel(u, v) {
      const cloud = fbm(u, v, 3, 4, 11);
      const grain = fbm(u, v, 48, 2, 17);
      const base = mix(rgb(0xe6ebe7), rgb(0xf1f3ef), cloud);
      const shade = 0.975 + grain * 0.04;
      return { color: [base[0] * shade, base[1] * shade, base[2] * shade], rough: 0.3 + cloud * 0.08, height: cloud * 0.4 + grain * 0.2 };
    },
  },
  {
    id: "marble",
    label: "Marble",
    swatch: "#EEECE8",
    grout: "#B5B1AA",
    roughness: 0.14,
    normalScale: 0.12,
    pixel(u, v) {
      // Broad, softly warped veins over a faint cloudy ground, like honed Carrara.
      const warp = fbm(u, v, 2, 5, 23);
      const cloud = fbm(u, v, 3, 5, 29);
      const detail = fbm(u, v, 8, 3, 41);
      const main = Math.pow(Math.max(0, 1 - Math.abs(Math.sin(TAU * (u + v) + warp * 9))), 7) * smooth(0.35, 0.7, cloud);
      const thread = Math.pow(Math.max(0, 1 - Math.abs(Math.sin(TAU * (2 * u - v) + warp * 6 + detail * 2))), 30);
      let color = mix(rgb(0xf3f1ed), rgb(0xe2dfd9), cloud * 0.8);
      color = mix(color, rgb(0x9a9893), main * 0.55);
      color = mix(color, rgb(0xb3a690), thread * 0.35);
      return { color, rough: 0.1 + main * 0.08, height: 0.6 - main * 0.5 };
    },
  },
  {
    id: "travertine",
    label: "Travertine",
    swatch: "#D8C6A6",
    grout: "#A8957A",
    roughness: 0.58,
    normalScale: 0.6,
    pixel(u, v) {
      // Soft sedimentary drift with scattered pores, kept low-contrast so it reads as stone, not grain.
      const drift = fbm(u, v, 3, 5, 53);
      const cloud = fbm(u, v, 5, 4, 57);
      const band = 0.5 + 0.5 * Math.sin(TAU * 3 * v + drift * 4 + cloud);
      const pits = smooth(0.74, 0.82, fbm(u, v, 28, 2, 61)) * smooth(0.3, 0.6, cloud);
      let color = mix(rgb(0xcdb894), rgb(0xe6d9bf), cloud * 0.7 + band * 0.3);
      color = mix(color, rgb(0x9a8463), pits * 0.5);
      return { color, rough: 0.52 + pits * 0.3, height: band * 0.3 - pits };
    },
  },
  {
    id: "concrete",
    label: "Concrete",
    swatch: "#A3A19C",
    grout: "#5E5C58",
    roughness: 0.8,
    normalScale: 0.45,
    pixel(u, v, x, y) {
      const mottle = fbm(u, v, 4, 5, 71);
      const pores = fbm(u, v, 32, 3, 79);
      const fleck = hash(x, y, 83);
      const shade = 0.86 + mottle * 0.26 + (fleck > 0.992 ? -0.16 : fleck < 0.006 ? 0.1 : 0);
      const base = rgb(0xa3a19c);
      return { color: [base[0] * shade, base[1] * shade, base[2] * shade], rough: 0.74 + pores * 0.12, height: mottle * 0.5 + pores * 0.5 };
    },
  },
  {
    id: "terrazzo",
    label: "Terrazzo",
    swatch: "#E6E0D5",
    grout: "#AFA799",
    roughness: 0.24,
    normalScale: 0.08,
    chips: ["#8E8B86", "#B8735A", "#3E3F41", "#F7F5F0", "#C9B79C", "#6E7F7A"],
    pixel(u, v) {
      const cloud = fbm(u, v, 5, 3, 97);
      const base = mix(rgb(0xe1dbcf), rgb(0xebe6dc), cloud);
      return { color: base, rough: 0.22, height: cloud * 0.2 };
    },
  },
];

export const DEFAULT_FINISH = FINISHES[0].id;
export const finishById = (id) => FINISHES.find((finish) => finish.id === id) || FINISHES[0];

function makeCanvas(size) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

function drawChips(context, size, colors) {
  let seed = 7;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const count = Math.round(1500 * (size / 1024) ** 2);
  for (let index = 0; index < count; index += 1) {
    const radius = size * (0.002 + Math.pow(random(), 3) * 0.012);
    const cx = random() * size;
    const cy = random() * size;
    const sides = 5 + Math.floor(random() * 3);
    const turn = random() * TAU;
    context.fillStyle = colors[Math.floor(random() * colors.length)];
    // Draw wrapped copies so chips crossing an edge continue on the other side.
    for (const dx of [-size, 0, size]) {
      for (const dy of [-size, 0, size]) {
        if (cx + dx < -radius * 2 || cx + dx > size + radius * 2 || cy + dy < -radius * 2 || cy + dy > size + radius * 2) continue;
        context.beginPath();
        for (let side = 0; side < sides; side += 1) {
          const angle = turn + (side / sides) * TAU;
          const reach = radius * (0.65 + 0.35 * Math.sin(angle * 3 + turn));
          const px = cx + dx + Math.cos(angle) * reach;
          const py = cy + dy + Math.sin(angle) * reach;
          if (side) context.lineTo(px, py);
          else context.moveTo(px, py);
        }
        context.closePath();
        context.fill();
      }
    }
  }
}

const canvasCache = new Map();

/** Albedo, roughness and normal canvases for one finish at one resolution. */
export function finishCanvases(finish, size) {
  const key = `${finish.id}:${size}`;
  if (canvasCache.has(key)) return canvasCache.get(key);
  const albedo = makeCanvas(size);
  const rough = makeCanvas(size);
  const normal = makeCanvas(size);
  const albedoData = new ImageData(size, size);
  const roughData = new ImageData(size, size);
  const normalData = new ImageData(size, size);
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const sample = finish.pixel(x / size, y / size, x, y);
      const index = y * size + x;
      const offset = index * 4;
      albedoData.data[offset] = sample.color[0];
      albedoData.data[offset + 1] = sample.color[1];
      albedoData.data[offset + 2] = sample.color[2];
      albedoData.data[offset + 3] = 255;
      const roughness = Math.min(255, Math.max(0, sample.rough * 255));
      roughData.data[offset] = roughness;
      roughData.data[offset + 1] = roughness;
      roughData.data[offset + 2] = roughness;
      roughData.data[offset + 3] = 255;
      heights[index] = sample.height;
    }
  }
  const strength = size / 256;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const left = heights[y * size + ((x - 1 + size) % size)];
      const right = heights[y * size + ((x + 1) % size)];
      const up = heights[((y - 1 + size) % size) * size + x];
      const down = heights[((y + 1) % size) * size + x];
      const nx = (left - right) * strength;
      const ny = (down - up) * strength;
      const length = Math.hypot(nx, ny, 1);
      const offset = (y * size + x) * 4;
      normalData.data[offset] = (nx / length * 0.5 + 0.5) * 255;
      normalData.data[offset + 1] = (ny / length * 0.5 + 0.5) * 255;
      normalData.data[offset + 2] = (1 / length * 0.5 + 0.5) * 255;
      normalData.data[offset + 3] = 255;
    }
  }
  const albedoContext = albedo.getContext("2d");
  albedoContext.putImageData(albedoData, 0, 0);
  if (finish.chips) drawChips(albedoContext, size, finish.chips);
  rough.getContext("2d").putImageData(roughData, 0, 0);
  normal.getContext("2d").putImageData(normalData, 0, 0);
  const result = { albedo, rough, normal };
  canvasCache.set(key, result);
  return result;
}

let grainCanvas = null;

/** A neutral, near-white sand texture; the grout colour comes from the material. */
export function groutCanvas() {
  if (grainCanvas) return grainCanvas;
  const size = 256;
  grainCanvas = makeCanvas(size);
  const data = new ImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const value = 226 + fbm(x / size, y / size, 16, 3, 101) * 22 + (hash(x, y, 103) - 0.5) * 18;
      const offset = (y * size + x) * 4;
      data.data[offset] = value;
      data.data[offset + 1] = value;
      data.data[offset + 2] = value;
      data.data[offset + 3] = 255;
    }
  }
  grainCanvas.getContext("2d").putImageData(data, 0, 0);
  return grainCanvas;
}

/** A soft fall-off used for contact shading at wall bases and the stage light pool. */
export function gradientTexture(kind) {
  const radial = kind === "radial";
  const canvas = makeCanvas(radial ? 256 : 4);
  canvas.height = radial ? 256 : 128;
  const context = canvas.getContext("2d");
  const gradient = radial
    ? context.createRadialGradient(128, 128, 0, 128, 128, 128)
    : context.createLinearGradient(0, canvas.height, 0, 0);
  if (radial) {
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.45, "rgba(255,255,255,.42)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
  } else if (kind === "wall") {
    // Stop 0 is the wall base (uv.y = 0): a touch of occlusion there, brighter toward the top.
    gradient.addColorStop(0, "rgb(206,206,206)");
    gradient.addColorStop(0.1, "rgb(224,224,224)");
    gradient.addColorStop(0.45, "rgb(244,244,244)");
    gradient.addColorStop(1, "rgb(255,255,255)");
  } else {
    // v = 0 at the wall, v = 1 toward the room.
    gradient.addColorStop(0, "rgba(0,0,0,1)");
    gradient.addColorStop(0.18, "rgba(0,0,0,.55)");
    gradient.addColorStop(0.5, "rgba(0,0,0,.16)");
    gradient.addColorStop(1, "rgba(0,0,0,0)");
  }
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function canvasTexture(canvas, { color = false, repeat = 1, anisotropy = 1 } = {}) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = anisotropy;
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return texture;
}
