"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  DOOR_HEIGHT, SLAB_BOTTOM, TILE_TOP, WALL_HEIGHT,
  buildPieceHighlight, buildRoomShell, buildTiles, createPieceIndex, createProjector, pointInMultiPolygon,
} from "./room-scene/build.js";
import { DEFAULT_FINISH, FINISHES, canvasTexture, finishById, finishCanvases, gradientTexture, groutCanvas } from "./room-scene/surfaces.js";
import { sceneTier } from "../lib/device-tier.js";
import styles from "./RoomScene.module.css";

const STAGE = "#0C2426";
const SECTION = "#163A3C";
const WALL_CAP = "#C6C2B8";
const PLASTER = "#E6E2DA";
const CUT_TINT = new THREE.Color("#8ED1B8");
const NARROW_TINT = new THREE.Color("#E8A25C");
const SELECT = new THREE.Color("#F2D7A0");
const CUTAWAY_HEIGHT = 0.34;
const VIEWS = [
  { id: "overview", label: "Overview" },
  { id: "eye", label: "Eye level" },
  { id: "plan", label: "Plan" },
];
const PATTERN_LABELS = {
  straight: "Straight lay",
  "half-offset": "Half offset",
  "third-offset": "Third offset",
  "two-thirds-offset": "Two-thirds offset",
  "quarter-offset": "Quarter offset",
  "diagonal-half-offset": "Diagonal half-offset",
  diagonal: "Diagonal",
  herringbone: "Herringbone",
};

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

const horizontalFov = (fov, aspect) => 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov) / 2) * aspect);

/** Camera placements for each view, fitted to the room's size and the viewport's shape. */
function cameraFor(view, { radius, floor, aspect, fill = 1 }) {
  // `fill` is the share of the frame left above any controls stacked over the bottom.
  const verticalFov = (fov) => 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov) / 2) * fill);
  if (view === "plan") {
    const fov = 28;
    const fit = radius / Math.sin(Math.min(verticalFov(fov), horizontalFov(fov, aspect)) / 2);
    return { position: new THREE.Vector3(0, fit * 1.04 + WALL_HEIGHT, 0.001), target: new THREE.Vector3(0, 0, 0), fov };
  }
  if (view === "eye") {
    // Stand just inside the floor corner farthest from the floor's centre and look across the room.
    let area = 0;
    let cx = 0;
    let cz = 0;
    for (const polygon of floor) {
      const ring = polygon[0];
      ring.forEach(([x1, z1], index) => {
        const [x2, z2] = ring[(index + 1) % ring.length];
        const cross = x1 * z2 - x2 * z1;
        area += cross;
        cx += (x1 + x2) * cross;
        cz += (z1 + z2) * cross;
      });
    }
    const centre = area ? new THREE.Vector2(cx / (3 * area), cz / (3 * area)) : new THREE.Vector2();
    // Score each corner by how much floor it can see inside a natural field of view.
    const step = Math.max(0.35, radius / 14);
    const samples = [];
    for (let x = -radius; x <= radius; x += step) {
      for (let z = -radius; z <= radius; z += step) if (pointInMultiPolygon([x, z], floor)) samples.push(new THREE.Vector2(x, z));
    }
    const sees = (from, to) => {
      for (let index = 1; index < 8; index += 1) {
        const probe = from.clone().lerp(to, index / 8);
        if (!pointInMultiPolygon([probe.x, probe.y], floor)) return false;
      }
      return true;
    };
    let best = null;
    for (const polygon of floor) {
      for (const [x, z] of polygon[0]) {
        const corner = new THREE.Vector2(x, z);
        const spot = corner.clone().addScaledVector(centre.clone().sub(corner).normalize(), 0.8);
        if (!pointInMultiPolygon([spot.x, spot.y], floor)) continue;
        const visible = samples.map((sample) => sample.clone().sub(spot)).filter((toward, index) => toward.length() > 0.5 && sees(spot, samples[index]));
        for (let turn = 0; turn < 24; turn += 1) {
          const heading = new THREE.Vector2(Math.cos((turn / 24) * Math.PI * 2), Math.sin((turn / 24) * Math.PI * 2));
          const score = visible.reduce((sum, toward) => sum + (toward.dot(heading) > toward.length() * Math.cos(0.6) ? 1 : 0), 0);
          if (!best || score > best.score) best = { spot, heading, score };
        }
      }
    }
    const spot = best?.spot || centre;
    const lookAt = best ? spot.clone().addScaledVector(best.heading, Math.max(2, radius)) : new THREE.Vector2(0, -1);
    return {
      position: new THREE.Vector3(spot.x, 1.6, spot.y),
      target: new THREE.Vector3(lookAt.x, 0.2, lookAt.y),
      fov: aspect > 1.4 ? 50 : 62,
    };
  }
  const fov = 34;
  const fit = (radius * 1.12) / Math.sin(Math.min(verticalFov(fov), horizontalFov(fov, aspect)) / 2);
  const elevation = THREE.MathUtils.degToRad(46);
  const azimuth = THREE.MathUtils.degToRad(38);
  return {
    position: new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation) * fit, Math.sin(elevation) * fit, Math.cos(azimuth) * Math.cos(elevation) * fit),
    target: new THREE.Vector3(0, 0.25, 0),
    fov,
  };
}

export default function RoomScene({ plan, selectedPieceNumber, onPieceSelect }) {
  const mountRef = useRef(null);
  const dockRef = useRef(null);
  const apiRef = useRef(null);
  const onSelectRef = useRef(onPieceSelect);
  const [unsupported, setUnsupported] = useState(false);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState("overview");
  const [finish, setFinish] = useState(DEFAULT_FINISH);
  const [cutMap, setCutMap] = useState(false);
  const [interacted, setInteracted] = useState(false);
  const settingsRef = useRef({ finish, cutMap, selectedPieceNumber });
  settingsRef.current = { finish, cutMap, selectedPieceNumber };
  onSelectRef.current = onPieceSelect;

  useEffect(() => {
    const host = mountRef.current;
    if (!host || !plan?.pieces?.length) return undefined;

    const tier = sceneTier();
    const lite = tier === "lite";
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let renderer;
    try {
      // Multisampling is skipped where the screen is dense enough to hide the edges, or the device is weak.
      renderer = new THREE.WebGLRenderer({ antialias: tier === "full" || (tier === "compact" && (window.devicePixelRatio || 1) < 2), powerPreference: "high-performance" });
    } catch {
      setUnsupported(true);
      return undefined;
    }
    const deviceRatio = window.devicePixelRatio || 1;
    let restRatio = Math.min(deviceRatio, { full: 1.75, compact: 1.25, lite: 1.15 }[tier]);
    let moveRatio = Math.min(restRatio, lite ? 0.8 : 1.1);
    renderer.setPixelRatio(restRatio);
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // The scene is static between wall moves, so the shadow map is redrawn only when needed.
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.domElement.setAttribute("role", "img");
    renderer.domElement.setAttribute("aria-label", "Interactive three-dimensional tile layout. Drag to orbit, scroll or pinch to zoom, select a tile for its size.");
    host.appendChild(renderer.domElement);

    const project = createProjector(plan);
    const radius = Math.hypot(project.width, project.length) / 2;
    const anisotropy = Math.min({ full: 4, compact: 2, lite: 1 }[tier], renderer.capabilities.getMaxAnisotropy());
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(STAGE);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
    scene.environment = environment;
    scene.environmentIntensity = 0.62;
    pmrem.dispose();

    // Light: warm late-afternoon sun, a cool sky fill, and image-based reflections.
    const sun = new THREE.DirectionalLight("#FFEBD2", 2.05);
    sun.position.set(-0.55, 0.95, -0.42).normalize().multiplyScalar(radius * 3 + 6);
    sun.castShadow = true;
    const shadowSize = { full: 2048, compact: 1024, lite: 512 }[tier];
    sun.shadow.mapSize.set(shadowSize, shadowSize);
    const shadowReach = radius + 1.2;
    Object.assign(sun.shadow.camera, { left: -shadowReach, right: shadowReach, top: shadowReach, bottom: -shadowReach, near: 0.5, far: radius * 6 + 14 });
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.015;
    sun.shadow.radius = tier === "full" ? 5 : 3;
    scene.add(sun, new THREE.HemisphereLight("#E6EEF0", "#4A4035", 0.5));

    // Materials. Textures are drawn once per finish and shared between mounts.
    const textureSize = { full: 1024, compact: 512, lite: 256 }[tier];
    const finishTextures = new Map();
    const texturesFor = (id) => {
      if (!finishTextures.has(id)) {
        const canvases = finishCanvases(finishById(id), textureSize);
        // Weak devices keep the colour map only; the roughness and normal maps cost two more texture reads per pixel.
        finishTextures.set(id, {
          map: canvasTexture(canvases.albedo, { color: true, anisotropy }),
          ...(lite ? {} : {
            roughnessMap: canvasTexture(canvases.rough, { anisotropy }),
            normalMap: canvasTexture(canvases.normal, { anisotropy }),
          }),
        });
      }
      return finishTextures.get(id);
    };
    // Clear coat only on capable devices; phones get the cheaper standard shader.
    const tileMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
    const groutTexture = canvasTexture(groutCanvas(), { color: true, repeat: 4, anisotropy });
    const groutMaterial = new THREE.MeshStandardMaterial({ map: groutTexture, roughness: 0.96 });
    const sectionMaterial = new THREE.MeshStandardMaterial({ color: SECTION, roughness: 0.9 });
    const wallGradient = gradientTexture("wall");
    const plasterMaterial = new THREE.MeshStandardMaterial({ color: PLASTER, roughness: 0.94, map: wallGradient });
    const capMaterial = new THREE.MeshStandardMaterial({ color: WALL_CAP, roughness: 0.9 });
    const skirtingMaterial = new THREE.MeshStandardMaterial({ color: "#F4F2EE", roughness: 0.45 });
    const jointMaterial = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.3, depthWrite: false });
    const shadeTexture = gradientTexture("linear");
    const shadeMaterial = new THREE.MeshBasicMaterial({ map: shadeTexture, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const poolTexture = gradientTexture("radial");
    const poolMaterial = new THREE.MeshBasicMaterial({ map: poolTexture, color: "#2A5A5C", transparent: true, opacity: 0.55, depthWrite: false });
    const groundShadowMaterial = new THREE.ShadowMaterial({ color: "#020a0b", opacity: 0.32, depthWrite: false });
    const highlightMaterial = new THREE.MeshBasicMaterial({ color: SELECT, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const hoverMaterial = new THREE.MeshBasicMaterial({ color: "#FFFFFF", transparent: true, opacity: 0.14, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const outlineMaterial = new THREE.LineBasicMaterial({ color: SELECT, transparent: true, opacity: 0.95 });

    const applyFinish = (id) => {
      const finishPreset = finishById(id);
      const maps = texturesFor(id);
      Object.assign(tileMaterial, maps);
      tileMaterial.roughness = lite ? 0.55 : 1;
      tileMaterial.normalScale.set(finishPreset.normalScale, finishPreset.normalScale);
      tileMaterial.needsUpdate = true;
      groutMaterial.color.set(finishPreset.grout);
      jointMaterial.color.set(finishPreset.grout).multiplyScalar(0.9);
    };

    // Geometry.
    const tiles = buildTiles(plan, project);
    const shell = buildRoomShell(plan, project);
    const tileMesh = new THREE.Mesh(tiles.geometry, tileMaterial);
    // Tiles only receive: a 10 mm slab casting into 2 mm joints just adds shadow-map noise.
    tileMesh.receiveShadow = true;
    const joints = new THREE.LineSegments(tiles.joints, jointMaterial);
    joints.renderOrder = 1;
    const bed = new THREE.Mesh(shell.bedGeometry, [groutMaterial, sectionMaterial]);
    bed.receiveShadow = true;
    const skirting = new THREE.Mesh(shell.skirtingGeometry, skirtingMaterial);
    skirting.castShadow = true;
    skirting.receiveShadow = true;
    const shade = new THREE.Mesh(shell.shadeGeometry, shadeMaterial);
    shade.renderOrder = 2;
    scene.add(tileMesh, joints, bed, skirting, shade);
    if (shell.voids) scene.add(new THREE.Mesh(shell.voids, sectionMaterial));

    const wallMaterials = [capMaterial, plasterMaterial];
    const walls = shell.walls.map((wall) => {
      const meshes = wall.parts.map((part) => {
        const mesh = new THREE.Mesh(part.geometry, wallMaterials);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.door = part.door;
        scene.add(mesh);
        return mesh;
      });
      return { ...wall, meshes, height: WALL_HEIGHT };
    });
    for (const geometry of shell.columns) {
      const column = new THREE.Mesh(geometry, wallMaterials);
      column.position.y = SLAB_BOTTOM;
      column.scale.y = WALL_HEIGHT - SLAB_BOTTOM;
      column.castShadow = true;
      column.receiveShadow = true;
      scene.add(column);
    }

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), groundShadowMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = SLAB_BOTTOM - 0.002;
    ground.scale.setScalar(radius * 4 + 8);
    ground.receiveShadow = true;
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), poolMaterial);
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = SLAB_BOTTOM - 0.004;
    pool.scale.set(radius * 4 + 4, radius * 3.2 + 3, 1);
    ground.renderOrder = -1;
    pool.renderOrder = -2;
    scene.add(pool, ground);

    // Camera and controls.
    const camera = new THREE.PerspectiveCamera(34, host.clientWidth / Math.max(1, host.clientHeight), 0.03, radius * 20 + 40);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.7;
    controls.zoomSpeed = 0.8;
    controls.screenSpacePanning = false;
    controls.minDistance = 0.4;
    controls.maxDistance = radius * 6 + 6;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    let frameFill = 1;
    const context = () => ({ radius, floor: shell.floor, aspect: camera.aspect, fill: frameFill });
    // On narrow screens the controls stack under the model; centre the room in the space above them.
    const frameAroundDock = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      const stacked = window.matchMedia("(max-width: 720px)").matches;
      const reserve = stacked && dockRef.current ? Math.min(height * 0.35, dockRef.current.offsetHeight + 10) : 0;
      camera.aspect = width / (height + reserve);
      frameFill = (height - reserve) / (height + reserve);
      if (reserve) camera.setViewOffset(width, height + reserve, 0, reserve, width, height);
      else camera.clearViewOffset();
    };
    frameAroundDock();
    const intro = cameraFor("overview", context());
    camera.fov = intro.fov;
    camera.position.copy(intro.position);
    controls.target.copy(intro.target);
    camera.updateProjectionMatrix();

    const draw = () => renderer.render(scene, camera);

    // Keep near/far tight around the subject so 2 mm joints stay crisp even on 16-bit depth buffers.
    const fitDepthRange = () => {
      const distance = camera.position.distanceTo(controls.target);
      // Hairlines help from afar; up close the modelled joints carry the detail.
      jointMaterial.opacity = THREE.MathUtils.clamp((distance - 1.2) / 6, 0, 0.3);
      const near = THREE.MathUtils.clamp(distance * 0.04, 0.02, 2);
      const far = distance + radius * 3 + WALL_HEIGHT * 2 + 4;
      if (Math.abs(near - camera.near) > near * 0.02 || Math.abs(far - camera.far) > far * 0.02) {
        camera.near = near;
        camera.far = far;
        camera.updateProjectionMatrix();
      }
    };

    let tween = null;
    const flyTo = (shot, duration = 1100) => {
      if (reducedMotion || duration === 0) {
        camera.position.copy(shot.position);
        controls.target.copy(shot.target);
        camera.fov = shot.fov;
        camera.updateProjectionMatrix();
        tween = null;
      } else {
        tween = { from: { position: camera.position.clone(), target: controls.target.clone(), fov: camera.fov }, to: shot, start: performance.now(), duration };
      }
      requestRender();
    };
    if (!reducedMotion) {
      // Opening move: drift down from a higher, wider angle into the overview.
      const start = intro.position.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.55).multiplyScalar(1.35);
      start.y *= 1.25;
      camera.position.copy(start);
      tween = { from: { position: start, target: intro.target.clone(), fov: intro.fov + 6 }, to: intro, start: performance.now() + 120, duration: 2100 };
    }

    // Tint vertices for the cut map; full finish leaves every tile untinted.
    const colors = tiles.geometry.getAttribute("color");
    const applyTints = (showCuts) => {
      const white = new THREE.Color(1, 1, 1);
      const tint = new THREE.Color();
      for (const record of tiles.records) {
        // A few percent of lot-to-lot tone variation, as with real fired tiles.
        const tone = 0.965 + (((record.piece.number * 2654435761) >>> 0) % 1000) / 1000 * 0.05;
        if (!showCuts || record.piece.full) tint.copy(white);
        else tint.copy(record.piece.belowMinimumCut ? NARROW_TINT : CUT_TINT);
        tint.multiplyScalar(tone);
        for (let index = record.start; index < record.start + record.count; index += 1) colors.setXYZ(index, tint.r, tint.g, tint.b);
      }
      colors.needsUpdate = true;
    };

    // Hover and selection overlays.
    const recordByNumber = new Map(tiles.records.map((record) => [record.piece.number, record]));
    const findRecord = createPieceIndex(tiles.records, project);
    const makeOverlay = (material, withOutline) => {
      const group = new THREE.Group();
      group.visible = false;
      const fill = new THREE.Mesh(new THREE.BufferGeometry(), material);
      fill.renderOrder = 3;
      group.add(fill);
      let outline = null;
      if (withOutline) {
        outline = new THREE.LineSegments(new THREE.BufferGeometry(), outlineMaterial);
        outline.renderOrder = 4;
        group.add(outline);
      }
      scene.add(group);
      let shown = null;
      return {
        show(record) {
          if (record === shown) return false;
          shown = record;
          group.visible = Boolean(record);
          if (!record) return true;
          const geometry = buildPieceHighlight(record, tiles.textureAngle);
          fill.geometry.dispose();
          fill.geometry = geometry.fill;
          if (outline) {
            outline.geometry.dispose();
            outline.geometry = geometry.outline;
          } else geometry.outline.dispose();
          return true;
        },
        get record() {
          return shown;
        },
      };
    };
    const hover = makeOverlay(hoverMaterial, false);
    const selection = makeOverlay(highlightMaterial, true);
    selection.show(recordByNumber.get(settingsRef.current.selectedPieceNumber) || null);

    // Rendering happens on demand: only while something moves, then the loop sleeps.
    let frame = 0;
    let visible = true;
    let lastTime = performance.now();
    let dirty = true;
    const raycaster = new THREE.Raycaster();
    const tilePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -TILE_TOP);
    const cameraFlat = new THREE.Vector2();

    const updateWalls = (dt, instant = reducedMotion) => {
      cameraFlat.set(camera.position.x, camera.position.z);
      const cameraInside = pointInMultiPolygon([cameraFlat.x, cameraFlat.y], shell.floor);
      let moving = false;
      for (const wall of walls) {
        const facing = (cameraFlat.x - wall.center[0]) * wall.normal[0] + (cameraFlat.y - wall.center[1]) * wall.normal[1];
        const target = !cameraInside && facing > 0 ? CUTAWAY_HEIGHT : WALL_HEIGHT;
        if (Math.abs(target - wall.height) > 0.002) {
          wall.height = instant ? target : wall.height + (target - wall.height) * (1 - Math.exp(-dt * 9));
          moving = true;
        } else wall.height = target;
        for (const mesh of wall.meshes) {
          if (mesh.userData.door) {
            mesh.visible = wall.height > DOOR_HEIGHT + 0.01;
            mesh.position.y = DOOR_HEIGHT;
            mesh.scale.y = Math.max(0.001, wall.height - DOOR_HEIGHT);
          } else {
            mesh.position.y = SLAB_BOTTOM;
            mesh.scale.y = wall.height - SLAB_BOTTOM;
          }
        }
      }
      return moving;
    };

    // Adaptive quality: drop resolution while moving, and step both ratios down if frames stay slow.
    let slowFrames = 0;
    let degraded = false;
    let ratio = restRatio;
    const useRatio = (next) => {
      if (Math.abs(next - ratio) < 0.01) return;
      ratio = next;
      renderer.setPixelRatio(next);
      renderer.setSize(host.clientWidth, host.clientHeight);
    };
    const watchFrameTime = (delta) => {
      if (degraded) return;
      slowFrames = delta > 30 ? slowFrames + 1 : Math.max(0, slowFrames - 2);
      if (slowFrames < 25) return;
      degraded = true;
      restRatio = Math.min(restRatio, 1);
      moveRatio = Math.min(moveRatio, 0.75);
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      renderer.shadowMap.needsUpdate = true;
    };
    let previousFrame = 0;
    let wasActive = false;

    const tick = (now) => {
      frame = 0;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      if (wasActive && previousFrame) watchFrameTime(now - previousFrame);
      previousFrame = now;
      lastTime = now;
      let active = false;
      if (tween && now >= tween.start) {
        const progress = Math.min(1, (now - tween.start) / tween.duration);
        const eased = easeInOut(progress);
        camera.position.lerpVectors(tween.from.position, tween.to.position, eased);
        controls.target.lerpVectors(tween.from.target, tween.to.target, eased);
        camera.fov = THREE.MathUtils.lerp(tween.from.fov, tween.to.fov, eased);
        camera.updateProjectionMatrix();
        if (progress >= 1) tween = null;
        active = true;
      } else if (tween) active = true;
      controls.enabled = !tween;
      if (controls.update()) active = true;
      fitDepthRange();
      if (updateWalls(dt)) {
        active = true;
        renderer.shadowMap.needsUpdate = true;
      }
      if (active || dirty) {
        useRatio(active ? moveRatio : restRatio);
        draw();
        dirty = false;
      }
      wasActive = active;
      // controls.update() may already have asked for the next frame through its change event.
      if (active && visible) frame ||= requestAnimationFrame(tick);
      else previousFrame = 0;
    };
    function requestRender() {
      dirty = true;
      if (!frame && visible) {
        lastTime = performance.now();
        frame = requestAnimationFrame(tick);
      }
    }
    controls.addEventListener("change", requestRender);
    controls.addEventListener("start", () => {
      tween = null;
      setInteracted(true);
    });

    // Picking: intersect the tile surface plane, then look the point up in the piece index.
    const pick = (event) => {
      const bounds = renderer.domElement.getBoundingClientRect();
      raycaster.setFromCamera(new THREE.Vector2(((event.clientX - bounds.left) / bounds.width) * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1), camera);
      const hit = raycaster.ray.intersectPlane(tilePlane, new THREE.Vector3());
      return hit ? findRecord(hit.x, hit.z) : null;
    };
    let pointerStart = null;
    let hoverFrame = 0;
    const onDown = (event) => {
      pointerStart = { x: event.clientX, y: event.clientY };
    };
    const onUp = (event) => {
      if (!pointerStart) return;
      const moved = Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 7;
      pointerStart = null;
      if (moved) return;
      const record = pick(event);
      if (selection.show(record)) requestRender();
      onSelectRef.current?.(record?.piece || null);
    };
    const onMove = (event) => {
      if (event.pointerType !== "mouse" || hoverFrame) return;
      hoverFrame = requestAnimationFrame(() => {
        hoverFrame = 0;
        const record = event.buttons ? null : pick(event);
        renderer.domElement.style.cursor = record ? "pointer" : event.buttons ? "grabbing" : "grab";
        if (hover.show(record)) requestRender();
      });
    };
    const onLeave = () => {
      if (hover.show(null)) requestRender();
    };
    const onDoubleClick = (event) => {
      const record = pick(event);
      if (!record) return;
      const [x0, z0, x1, z1] = record.box;
      const focus = new THREE.Vector3((x0 + x1) / 2, TILE_TOP, (z0 + z1) / 2);
      const offset = camera.position.clone().sub(controls.target).setLength(Math.max(1.2, Math.hypot(x1 - x0, z1 - z0) * 3.2));
      flyTo({ position: focus.clone().add(offset), target: focus, fov: camera.fov }, 900);
    };
    const canvas = renderer.domElement;
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("dblclick", onDoubleClick);

    const resizeObserver = new ResizeObserver(() => {
      if (!host.clientWidth || !host.clientHeight) return;
      frameAroundDock();
      camera.updateProjectionMatrix();
      renderer.setSize(host.clientWidth, host.clientHeight);
      requestRender();
    });
    resizeObserver.observe(host);
    const intersectionObserver = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && document.visibilityState === "visible";
      if (visible) requestRender();
    });
    intersectionObserver.observe(host);
    const onVisibility = () => {
      visible = document.visibilityState === "visible";
      if (visible) requestRender();
    };
    document.addEventListener("visibilitychange", onVisibility);

    applyFinish(settingsRef.current.finish);
    applyTints(settingsRef.current.cutMap);
    updateWalls(0, true);
    apiRef.current = {
      setFinish: (id) => { applyFinish(id); requestRender(); },
      setCutMap: (value) => { applyTints(value); requestRender(); },
      select: (number) => { if (selection.show(recordByNumber.get(number) || null)) requestRender(); },
      view: (id) => flyTo(cameraFor(id, context())),
    };
    requestRender();
    setUnsupported(false);
    setReady(true);

    return () => {
      apiRef.current = null;
      setReady(false);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(hoverFrame);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("dblclick", onDoubleClick);
      controls.dispose();
      const geometries = new Set();
      const materials = new Set();
      scene.traverse((object) => {
        if (object.geometry) geometries.add(object.geometry);
        for (const material of [object.material].flat()) if (material) materials.add(material);
      });
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      for (const maps of finishTextures.values()) for (const texture of Object.values(maps)) texture.dispose();
      for (const texture of [groutTexture, shadeTexture, poolTexture, wallGradient, environment]) texture.dispose();
      renderer.dispose();
      if (canvas.parentNode === host) host.removeChild(canvas);
    };
  }, [plan]);

  useEffect(() => { apiRef.current?.setFinish(finish); }, [finish]);
  useEffect(() => { apiRef.current?.setCutMap(cutMap); }, [cutMap]);
  useEffect(() => { apiRef.current?.select(selectedPieceNumber); }, [selectedPieceNumber]);

  const chooseView = (id) => {
    setView(id);
    apiRef.current?.view(id);
  };

  return (
    <div className={`scene-shell ${styles.shell}`}>
      <div className={`scene-stage ${styles.stage} ${ready ? styles.ready : ""}`} ref={mountRef}>
        {unsupported && <div className="scene-fallback">3D preview needs a browser with WebGL enabled.</div>}
      </div>
      <div className={styles.vignette} aria-hidden="true" />
      <div className={styles.meta}>
        <span className={styles.live} aria-hidden="true" />
        <span>{plan.pieces.length} pieces</span>
        <span className={styles.metaRule} aria-hidden="true" />
        <span>{PATTERN_LABELS[plan.pattern] || "Straight lay"}</span>
      </div>
      <div className={styles.dock} ref={dockRef}>
        <div className={styles.segmented} role="group" aria-label="Camera view">
          {VIEWS.map((item) => (
            <button key={item.id} type="button" aria-pressed={view === item.id} onClick={() => chooseView(item.id)}>{item.label}</button>
          ))}
        </div>
        <div className={styles.finishes}>
          <div className={styles.swatches} role="radiogroup" aria-label="Preview finish">
            {FINISHES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={finish === item.id}
                aria-label={`${item.label} finish`}
                title={item.label}
                className={styles.swatch}
                style={{ "--swatch": item.swatch, "--grout": item.grout }}
                onClick={() => setFinish(item.id)}
              />
            ))}
          </div>
          <span className={styles.finishName}>{finishById(finish).label}</span>
          <button type="button" className={styles.cutToggle} aria-pressed={cutMap} onClick={() => setCutMap((value) => !value)}>
            <i aria-hidden="true" />Cut map
          </button>
        </div>
      </div>
      <p className={`${styles.hint} ${interacted ? styles.hintGone : ""}`} aria-hidden="true">Drag to orbit · pinch or scroll to zoom · double-click a tile to focus</p>
    </div>
  );
}
