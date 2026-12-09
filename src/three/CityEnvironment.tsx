import { useEffect, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import { Environment } from "@react-three/drei";
import * as THREE from "three";
import type { TimeOfDay } from "@/state/environmentStore";
import { createSeededRng, detectRegionProfile } from "@/architecture/proceduralEngine";
import {
  getAsphaltTexturePair,
  getSidewalkPaverTexturePair,
  getWaterRippleTexture,
  getConcreteTexturePair,
} from "@/materials/textureGenerator";
import { useAreaStore, type PolygonRing } from "@/state/areaStore";

interface AtmospherePreset {
  zenith: string;
  horizon: string;
  fogColor: string;
  sunColor: string;
  sunIntensity: number;
  sunDir: [number, number, number];
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  ambientIntensity: number;
  envIntensity: number;
  exposure: number;
  groundColor: string;
}

const ATMOSPHERE_PRESETS: Record<TimeOfDay, AtmospherePreset> = {
  morning: {
    zenith: "#5d95cc",
    horizon: "#e9d7be",
    fogColor: "#d5dee6",
    sunColor: "#ffe4c2",
    sunIntensity: 2.15,
    sunDir: [0.68, 0.36, 0.64],
    hemiSky: "#cfe6ff",
    hemiGround: "#475261",
    hemiIntensity: 0.85,
    ambientIntensity: 0.32,
    envIntensity: 0.72,
    exposure: 1.02,
    groundColor: "#3a434d",
  },
  afternoon: {
    zenith: "#3e82c7",
    horizon: "#c2dbf0",
    fogColor: "#c5d8ea",
    sunColor: "#fff8ed",
    sunIntensity: 2.55,
    sunDir: [0.42, 0.88, 0.35],
    hemiSky: "#d9ecff",
    hemiGround: "#4f5966",
    hemiIntensity: 0.92,
    ambientIntensity: 0.36,
    envIntensity: 0.88,
    exposure: 1.0,
    groundColor: "#424b56",
  },
  golden_hour: {
    zenith: "#304a78",
    horizon: "#eb9f63",
    fogColor: "#d99e75",
    sunColor: "#ffb169",
    sunIntensity: 2.75,
    sunDir: [-0.84, 0.24, 0.5],
    hemiSky: "#ffd0a1",
    hemiGround: "#283242",
    hemiIntensity: 0.7,
    ambientIntensity: 0.28,
    envIntensity: 0.68,
    exposure: 1.06,
    groundColor: "#333a44",
  },
  night: {
    zenith: "#060d18",
    horizon: "#16243a",
    fogColor: "#0e1929",
    sunColor: "#8cb0de",
    sunIntensity: 0.68,
    sunDir: [0.5, 0.78, -0.38],
    hemiSky: "#243b5e",
    hemiGround: "#0c131d",
    hemiIntensity: 0.5,
    ambientIntensity: 0.22,
    envIntensity: 0.28,
    exposure: 0.96,
    groundColor: "#19202a",
  },
};

/**
 * Procedural Sky Dome with smooth zenith-to-horizon gradient and subtle solar disc.
 */
function SkyDome({
  preset,
  radius,
}: {
  preset: AtmospherePreset;
  radius: number;
}) {
  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color(preset.zenith) },
        uHorizon: { value: new THREE.Color(preset.horizon) },
        uSunDir: { value: new THREE.Vector3(...preset.sunDir).normalize() },
        uSunColor: { value: new THREE.Color(preset.sunColor) },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        varying vec3 vWorldDir;
        void main() {
          float h = clamp(vWorldDir.y, 0.0, 1.0);
          vec3 sky = mix(uHorizon, uZenith, pow(h, 0.55));
          float sunDot = max(dot(normalize(vWorldDir), uSunDir), 0.0);
          sky += uSunColor * pow(sunDot, 24.0) * 0.35;
          sky += uSunColor * smoothstep(0.9985, 0.9996, sunDot) * 0.9;
          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });
  }, []);

  useEffect(() => {
    material.uniforms.uZenith.value.set(preset.zenith);
    material.uniforms.uHorizon.value.set(preset.horizon);
    material.uniforms.uSunDir.value.set(...preset.sunDir).normalize();
    material.uniforms.uSunColor.value.set(preset.sunColor);
  }, [material, preset]);

  useEffect(() => {
    return () => material.dispose();
  }, [material]);

  return (
    <mesh material={material} userData={{ excludeFromGLB: true }}>
      <sphereGeometry args={[radius, 32, 20]} />
    </mesh>
  );
}

/**
 * AAA Lighting, Sky, Fog, Exposure, and Cascaded-style Shadow Rig.
 */
export function AtmosphereRig({
  timeOfDay,
  shadowsEnabled,
  sceneSpan,
}: {
  timeOfDay: TimeOfDay;
  shadowsEnabled: boolean;
  sceneSpan: number;
}) {
  const { gl } = useThree();
  const preset = ATMOSPHERE_PRESETS[timeOfDay];

  useEffect(() => {
    gl.toneMappingExposure = preset.exposure;
  }, [gl, preset.exposure]);

  const shadowExtent = Math.min(Math.max(sceneSpan * 0.58, 70), 260);
  const sunDist = Math.max(120, sceneSpan * 0.85);
  const sunPos: [number, number, number] = [
    preset.sunDir[0] * sunDist,
    preset.sunDir[1] * sunDist,
    preset.sunDir[2] * sunDist,
  ];

  return (
    <>
      <color attach="background" args={[preset.horizon]} />
      <fog
        attach="fog"
        args={[preset.fogColor, Math.max(80, sceneSpan * 0.65), Math.max(450, sceneSpan * 2.8)]}
      />
      <SkyDome preset={preset} radius={Math.max(3200, sceneSpan * 5)} />
      <ambientLight intensity={preset.ambientIntensity} />
      <hemisphereLight
        args={[preset.hemiSky, preset.hemiGround, preset.hemiIntensity]}
      />
      <directionalLight
        position={sunPos}
        color={preset.sunColor}
        intensity={preset.sunIntensity}
        castShadow={shadowsEnabled}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={10}
        shadow-camera-far={sunDist * 2.5}
        shadow-camera-left={-shadowExtent}
        shadow-camera-right={shadowExtent}
        shadow-camera-top={shadowExtent}
        shadow-camera-bottom={-shadowExtent}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />
      <Environment
        preset={timeOfDay === "night" ? "night" : timeOfDay === "golden_hour" ? "sunset" : "city"}
        environmentIntensity={preset.envIntensity}
      />
    </>
  );
}

export function getGroundPreviewColor(timeOfDay: TimeOfDay): string {
  return ATMOSPHERE_PRESETS[timeOfDay].groundColor;
}

/**
 * Creates shared urban road, sidewalk, water, and vegetation materials.
 */
export function useUrbanEnvironmentMaterials(timeOfDay: TimeOfDay) {
  return useMemo(() => {
    const asphalt = getAsphaltTexturePair();
    const sidewalk = getSidewalkPaverTexturePair();
    const concrete = getConcreteTexturePair();
    const waterBump = getWaterRippleTexture();
    const isNight = timeOfDay === "night";

    const roadMat = new THREE.MeshStandardMaterial({
      color: isNight ? "#262c34" : "#3a4048",
      map: asphalt.map,
      bumpMap: asphalt.bumpMap,
      bumpScale: 0.04,
      roughness: isNight ? 0.68 : 0.88,
      metalness: 0.05,
    });

    const sidewalkMat = new THREE.MeshStandardMaterial({
      color: isNight ? "#5a636e" : "#9aa3ad",
      map: sidewalk.map,
      bumpMap: sidewalk.bumpMap,
      bumpScale: 0.03,
      roughness: 0.88,
      metalness: 0.02,
    });

    const pathMat = new THREE.MeshStandardMaterial({
      color: isNight ? "#505966" : "#8e96a0",
      map: concrete.map,
      bumpMap: concrete.bumpMap,
      bumpScale: 0.02,
      roughness: 0.9,
      metalness: 0.02,
    });

    const parkMat = new THREE.MeshStandardMaterial({
      color: isNight ? "#213b29" : "#446e48",
      roughness: 0.95,
      metalness: 0.0,
    });

    const forestMat = new THREE.MeshStandardMaterial({
      color: isNight ? "#182e1f" : "#2f5732",
      roughness: 0.96,
      metalness: 0.0,
    });

    const waterMat = new THREE.MeshStandardMaterial({
      color: isNight ? "#163147" : "#265978",
      bumpMap: waterBump,
      bumpScale: 0.05,
      roughness: 0.16,
      metalness: 0.35,
      envMapIntensity: isNight ? 0.6 : 1.35,
    });

    const markingMat = new THREE.MeshStandardMaterial({
      color: "#e2e8f0",
      roughness: 0.72,
      metalness: 0.0,
    });

    const lampPoleMat = new THREE.MeshStandardMaterial({
      color: "#222831",
      roughness: 0.45,
      metalness: 0.7,
    });

    const lampHeadMat = new THREE.MeshStandardMaterial({
      color: isNight || timeOfDay === "golden_hour" ? "#ffe3a3" : "#cbd5e1",
      emissive: isNight ? "#ffb84d" : timeOfDay === "golden_hour" ? "#ffa63b" : "#000000",
      emissiveIntensity: isNight ? 2.4 : timeOfDay === "golden_hour" ? 0.85 : 0,
      roughness: 0.3,
    });

    const trunkMat = new THREE.MeshStandardMaterial({
      color: "#544030",
      roughness: 0.92,
      metalness: 0.0,
    });

    const broadleafMat = new THREE.MeshStandardMaterial({
      color: isNight ? "#223f28" : "#3b6e3c",
      roughness: 0.88,
      metalness: 0.0,
    });

    const ashokaMat = new THREE.MeshStandardMaterial({
      color: isNight ? "#1d3823" : "#2f5f35",
      roughness: 0.86,
      metalness: 0.0,
    });

    const palmMat = new THREE.MeshStandardMaterial({
      color: isNight ? "#284729" : "#4b7d42",
      roughness: 0.82,
      metalness: 0.0,
    });

    const benchMat = new THREE.MeshStandardMaterial({
      color: "#7c5534",
      roughness: 0.7,
      metalness: 0.1,
    });

    return {
      roadMat,
      sidewalkMat,
      pathMat,
      parkMat,
      forestMat,
      waterMat,
      markingMat,
      lampPoleMat,
      lampHeadMat,
      trunkMat,
      broadleafMat,
      ashokaMat,
      palmMat,
      benchMat,
    };
  }, [timeOfDay]);
}

function createPalmCrownGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const frondCount = 6;
  for (let i = 0; i < frondCount; i++) {
    const a = (i / frondCount) * Math.PI * 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const perpX = -sin;
    const perpZ = cos;

    const base = new THREE.Vector3(0, 0.12, 0);
    const midL = new THREE.Vector3(cos * 0.55 + perpX * 0.22, 0.28, sin * 0.55 + perpZ * 0.22);
    const midR = new THREE.Vector3(cos * 0.55 - perpX * 0.22, 0.28, sin * 0.55 - perpZ * 0.22);
    const tip = new THREE.Vector3(cos * 1.15, -0.25, sin * 1.15);

    positions.push(
      base.x, base.y, base.z, midL.x, midL.y, midL.z, midR.x, midR.y, midR.z,
      midL.x, midL.y, midL.z, tip.x, tip.y, tip.z, midR.x, midR.y, midR.z,
      base.x, base.y, base.z, midR.x, midR.y, midR.z, midL.x, midL.y, midL.z,
      midL.x, midL.y, midL.z, midR.x, midR.y, midR.z, tip.x, tip.y, tip.z
    );
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

type PropTransform = {
  x: number;
  y: number;
  z: number;
  rotY: number;
  sx: number;
  sy: number;
  sz: number;
};

function pointInRing2D(x: number, y: number, pts: THREE.Vector2[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersects = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

const MAJOR_HIGHWAYS = new Set([
  "motorway",
  "trunk",
  "primary",
  "secondary",
  "tertiary",
]);

const VEHICULAR_HIGHWAYS = new Set([
  "motorway",
  "motorway_link",
  "trunk",
  "trunk_link",
  "primary",
  "primary_link",
  "secondary",
  "secondary_link",
  "tertiary",
  "tertiary_link",
  "residential",
  "living_street",
  "unclassified",
  "service",
]);

const ROAD_HALF_WIDTH_LOOKUP: Record<string, number> = {
  motorway: 4.5,
  motorway_link: 2.5,
  trunk: 3.5,
  trunk_link: 2.0,
  primary: 3.0,
  primary_link: 2.0,
  secondary: 2.5,
  secondary_link: 1.8,
  tertiary: 2.0,
  tertiary_link: 1.5,
  residential: 1.8,
  living_street: 1.6,
  unclassified: 1.8,
  service: 1.2,
};

/**
 * Generates instanced road markings, crosswalks, streetlights, multi-species trees, and benches.
 */
export function StreetFurnitureAndVegetation({
  visible,
  buildingBoundsList,
  timeOfDay,
}: {
  visible: boolean;
  buildingBoundsList: Array<{ box: THREE.Box2; outline: THREE.Vector2[] }>;
  timeOfDay: TimeOfDay;
}) {
  const roads = useAreaStore((s) => s.roads);
  const parks = useAreaStore((s) => s.parks);
  const forests = useAreaStore((s) => s.forests);
  const projection = useAreaStore((s) => s.projection);

  const mats = useUrbanEnvironmentMaterials(timeOfDay);

  useEffect(() => {
    return () => {
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [mats]);

  const {
    laneMarkings,
    crosswalkStripes,
    lampPoles,
    lampHeads,
    broadleafTrunks,
    broadleafCanopies,
    ashokaTrunks,
    ashokaCanopies,
    palmTrunks,
    palmCanopies,
    benches,
  } = useMemo(() => {
    const laneMarkings: PropTransform[] = [];
    const crosswalkStripes: PropTransform[] = [];
    const lampPoles: PropTransform[] = [];
    const lampHeads: PropTransform[] = [];
    const broadleafTrunks: PropTransform[] = [];
    const broadleafCanopies: PropTransform[] = [];
    const ashokaTrunks: PropTransform[] = [];
    const ashokaCanopies: PropTransform[] = [];
    const palmTrunks: PropTransform[] = [];
    const palmCanopies: PropTransform[] = [];
    const benches: PropTransform[] = [];
    const empty = {
      laneMarkings,
      crosswalkStripes,
      lampPoles,
      lampHeads,
      broadleafTrunks,
      broadleafCanopies,
      ashokaTrunks,
      ashokaCanopies,
      palmTrunks,
      palmCanopies,
      benches,
    };
    if (!projection || !visible) return empty;

    const { refLat, refLng, scaleX, scaleY, bbox } = projection;
    const region = detectRegionProfile(refLat, refLng);
    const rng = createSeededRng(
      Math.round(refLat * 10000) ^ (Math.round(refLng * 10000) << 12)
    );

    const isInsideBuilding = (x: number, y: number): boolean => {
      const pt = new THREE.Vector2(x, y);
      for (const b of buildingBoundsList) {
        if (!b.box.containsPoint(pt)) continue;
        if (pointInRing2D(x, y, b.outline)) return true;
      }
      return false;
    };

    const inSceneBbox = (lat: number, lon: number) =>
      lat >= bbox.minLat && lat <= bbox.maxLat && lon >= bbox.minLng && lon <= bbox.maxLng;

    // 1. Road markings, crosswalks, streetlights & avenue trees
    const placedPropGrid = new Set<string>();
    const markCell = (x: number, y: number, cellSize = 4.5) => {
      const key = `${Math.round(x / cellSize)}_${Math.round(y / cellSize)}`;
      if (placedPropGrid.has(key)) return false;
      placedPropGrid.add(key);
      return true;
    };

    for (const road of roads) {
      if (!road.geometry || road.geometry.length < 2) continue;
      const hwType: string = road.tags?.highway ?? "";
      if (!VEHICULAR_HIGHWAYS.has(hwType) || road.tags?.bridge === "yes") continue;

      const halfW = ROAD_HALF_WIDTH_LOOKUP[hwType] ?? 1.5;
      const isMajor = MAJOR_HIGHWAYS.has(hwType);
      const pts: THREE.Vector2[] = [];
      for (const pt of road.geometry) {
        if (!inSceneBbox(pt.lat, pt.lon)) continue;
        pts.push(
          new THREE.Vector2((pt.lon - refLng) * scaleX, (pt.lat - refLat) * scaleY)
        );
      }
      if (pts.length < 2) continue;

      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const segLen = Math.hypot(dx, dy);
        if (segLen < 2.2) continue;

        const tx = dx / segLen;
        const ty = dy / segLen;
        const nx = -ty;
        const ny = tx;
        // World rotY aligned with tangent (tx, -ty)
        const rotY = Math.atan2(tx, -ty);

        // Dashed center markings on major roads
        if (isMajor && laneMarkings.length < 4000) {
          const step = 3.2;
          const count = Math.floor(segLen / step);
          for (let k = 0; k < count; k++) {
            const dist = (k + 0.5) * step;
            const mx = a.x + tx * dist;
            const my = a.y + ty * dist;
            laneMarkings.push({
              x: mx,
              y: 0.112,
              z: -my,
              rotY,
              sx: 0.1,
              sy: 0.015,
              sz: 1.35,
            });
          }
        }

        // Crosswalk stripes near longer road ends
        if (isMajor && segLen > 8 && crosswalkStripes.length < 1800) {
          const cx = a.x + tx * 2.4;
          const cy = a.y + ty * 2.4;
          const stripeCount = Math.max(3, Math.floor((halfW * 1.6) / 0.55));
          for (let s = 0; s < stripeCount; s++) {
            const offset = (s - (stripeCount - 1) * 0.5) * 0.55;
            crosswalkStripes.push({
              x: cx + nx * offset,
              y: 0.114,
              z: -(cy + ny * offset),
              rotY,
              sx: 0.24,
              sy: 0.015,
              sz: 1.25,
            });
          }
        }

        // Streetlights & street trees along sidewalk edges
        const curbOffset = halfW + 0.42;
        const lightStep = isMajor ? 11.5 : 15;
        const lightCount = Math.floor(segLen / lightStep);
        for (let k = 0; k < lightCount; k++) {
          const dist = (k + 0.5) * lightStep;
          const side = k % 2 === 0 ? 1 : -1;
          const px = a.x + tx * dist + nx * curbOffset * side;
          const py = a.y + ty * dist + ny * curbOffset * side;
          if (isInsideBuilding(px, py) || !markCell(px, py, 5.5)) continue;

          if (lampPoles.length < 1200) {
            const poleH = 3.1;
            const lampRot = Math.atan2(-nx * side, ny * side);
            lampPoles.push({
              x: px,
              y: poleH * 0.5,
              z: -py,
              rotY: lampRot,
              sx: 0.09,
              sy: poleH,
              sz: 0.09,
            });
            lampHeads.push({
              x: px - nx * side * 0.35,
              y: poleH - 0.05,
              z: -(py - ny * side * 0.35),
              rotY: lampRot,
              sx: 0.24,
              sy: 0.09,
              sz: 0.65,
            });
          }

          // Tree between lamps
          if (rng() < (isMajor ? 0.72 : 0.48)) {
            const txPos = a.x + tx * (dist + lightStep * 0.45) - nx * curbOffset * side;
            const tyPos = a.y + ty * (dist + lightStep * 0.45) - ny * curbOffset * side;
            if (!isInsideBuilding(txPos, tyPos) && markCell(txPos, tyPos, 4.0)) {
              const speciesRoll = rng();
              const scale = 0.8 + rng() * 0.55;
              if (
                (region === "indian_urban" && speciesRoll < 0.34 && palmTrunks.length < 1000) ||
                (region !== "indian_urban" && speciesRoll < 0.08 && palmTrunks.length < 1000)
              ) {
                palmTrunks.push({ x: txPos, y: 1.9 * scale, z: -tyPos, rotY: rng() * 6.28, sx: 0.14, sy: 3.8 * scale, sz: 0.14 });
                palmCanopies.push({ x: txPos, y: 3.7 * scale, z: -tyPos, rotY: rng() * 6.28, sx: 1.5 * scale, sy: 0.65 * scale, sz: 1.5 * scale });
              } else if (
                (region === "indian_urban" && speciesRoll < 0.65 && ashokaTrunks.length < 1200) ||
                speciesRoll < 0.35
              ) {
                ashokaTrunks.push({ x: txPos, y: 1.1 * scale, z: -tyPos, rotY: 0, sx: 0.16, sy: 2.2 * scale, sz: 0.16 });
                ashokaCanopies.push({ x: txPos, y: 2.75 * scale, z: -tyPos, rotY: 0, sx: 0.9 * scale, sy: 2.4 * scale, sz: 0.9 * scale });
              } else if (broadleafTrunks.length < 1800) {
                broadleafTrunks.push({ x: txPos, y: 1.0 * scale, z: -tyPos, rotY: 0, sx: 0.18, sy: 2.0 * scale, sz: 0.18 });
                broadleafCanopies.push({ x: txPos, y: 2.45 * scale, z: -tyPos, rotY: 0, sx: 1.25 * scale, sy: 1.15 * scale, sz: 1.25 * scale });
              }
            }
          }
        }
      }
    }

    // 2. Populate parks & forests with multi-species trees and benches
    const greenAreas: Array<{ ring: PolygonRing; isForest: boolean }> = [
      ...parks.map((ring) => ({ ring, isForest: false })),
      ...forests.map((ring) => ({ ring, isForest: true })),
    ];

    for (const area of greenAreas) {
      const pts = area.ring.ring.map(
        (p) => new THREE.Vector2((p.lon - refLng) * scaleX, (p.lat - refLat) * scaleY)
      );
      if (pts.length < 3) continue;
      const box = new THREE.Box2().setFromPoints(pts);
      const areaW = box.max.x - box.min.x;
      const areaH = box.max.y - box.min.y;
      const approxArea = areaW * areaH;
      const targetTrees = Math.min(
        area.isForest ? 90 : 45,
        Math.max(2, Math.floor(approxArea / (area.isForest ? 32 : 70)))
      );

      let placed = 0;
      for (let attempt = 0; attempt < targetTrees * 3 && placed < targetTrees; attempt++) {
        const rx = box.min.x + rng() * areaW;
        const ry = box.min.y + rng() * areaH;
        if (!pointInRing2D(rx, ry, pts)) continue;
        if (isInsideBuilding(rx, ry) || !markCell(rx, ry, 3.2)) continue;
        placed++;

        const scale = 0.78 + rng() * 0.72;
        const roll = rng();
        if (region === "indian_urban" && roll < 0.25 && palmTrunks.length < 1000) {
          palmTrunks.push({ x: rx, y: 1.9 * scale, z: -ry, rotY: rng() * 6.28, sx: 0.14, sy: 3.8 * scale, sz: 0.14 });
          palmCanopies.push({ x: rx, y: 3.7 * scale, z: -ry, rotY: rng() * 6.28, sx: 1.55 * scale, sy: 0.7 * scale, sz: 1.55 * scale });
        } else if (roll < 0.55 && ashokaTrunks.length < 1200) {
          ashokaTrunks.push({ x: rx, y: 1.05 * scale, z: -ry, rotY: 0, sx: 0.15, sy: 2.1 * scale, sz: 0.15 });
          ashokaCanopies.push({ x: rx, y: 2.65 * scale, z: -ry, rotY: 0, sx: 0.85 * scale, sy: 2.25 * scale, sz: 0.85 * scale });
        } else if (broadleafTrunks.length < 1800) {
          broadleafTrunks.push({ x: rx, y: 0.95 * scale, z: -ry, rotY: 0, sx: 0.18, sy: 1.9 * scale, sz: 0.18 });
          broadleafCanopies.push({ x: rx, y: 2.35 * scale, z: -ry, rotY: 0, sx: 1.3 * scale, sy: 1.15 * scale, sz: 1.3 * scale });
        }

        if (!area.isForest && placed <= 4 && benches.length < 400 && rng() < 0.4) {
          benches.push({
            x: rx + 1.1,
            y: 0.22,
            z: -ry,
            rotY: rng() * Math.PI,
            sx: 0.9,
            sy: 0.35,
            sz: 0.35,
          });
        }
      }
    }

    return {
      laneMarkings,
      crosswalkStripes,
      lampPoles,
      lampHeads,
      broadleafTrunks,
      broadleafCanopies,
      ashokaTrunks,
      ashokaCanopies,
      palmTrunks,
      palmCanopies,
      benches,
    };
  }, [roads, parks, forests, projection, visible, buildingBoundsList]);

  const boxGeom = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const cylGeom = useMemo(() => new THREE.CylinderGeometry(0.45, 0.55, 1, 7), []);
  const sphereGeom = useMemo(() => new THREE.IcosahedronGeometry(1, 1), []);
  const coneGeom = useMemo(() => new THREE.ConeGeometry(1, 1, 8), []);
  const palmCrownGeom = useMemo(() => createPalmCrownGeometry(), []);

  useEffect(() => {
    return () => {
      boxGeom.dispose();
      cylGeom.dispose();
      sphereGeom.dispose();
      coneGeom.dispose();
      palmCrownGeom.dispose();
    };
  }, [boxGeom, cylGeom, sphereGeom, coneGeom, palmCrownGeom]);

  const refs = {
    laneMarkings: useRef<THREE.InstancedMesh>(null),
    crosswalkStripes: useRef<THREE.InstancedMesh>(null),
    lampPoles: useRef<THREE.InstancedMesh>(null),
    lampHeads: useRef<THREE.InstancedMesh>(null),
    broadleafTrunks: useRef<THREE.InstancedMesh>(null),
    broadleafCanopies: useRef<THREE.InstancedMesh>(null),
    ashokaTrunks: useRef<THREE.InstancedMesh>(null),
    ashokaCanopies: useRef<THREE.InstancedMesh>(null),
    palmTrunks: useRef<THREE.InstancedMesh>(null),
    palmCanopies: useRef<THREE.InstancedMesh>(null),
    benches: useRef<THREE.InstancedMesh>(null),
  };

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const fill = (mesh: THREE.InstancedMesh | null, list: PropTransform[]) => {
      if (!mesh) return;
      mesh.count = list.length;
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        dummy.position.set(t.x, t.y, t.z);
        dummy.rotation.set(0, t.rotY, 0);
        dummy.scale.set(t.sx, t.sy, t.sz);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    };
    fill(refs.laneMarkings.current, laneMarkings);
    fill(refs.crosswalkStripes.current, crosswalkStripes);
    fill(refs.lampPoles.current, lampPoles);
    fill(refs.lampHeads.current, lampHeads);
    fill(refs.broadleafTrunks.current, broadleafTrunks);
    fill(refs.broadleafCanopies.current, broadleafCanopies);
    fill(refs.ashokaTrunks.current, ashokaTrunks);
    fill(refs.ashokaCanopies.current, ashokaCanopies);
    fill(refs.palmTrunks.current, palmTrunks);
    fill(refs.palmCanopies.current, palmCanopies);
    fill(refs.benches.current, benches);
  }, [
    laneMarkings,
    crosswalkStripes,
    lampPoles,
    lampHeads,
    broadleafTrunks,
    broadleafCanopies,
    ashokaTrunks,
    ashokaCanopies,
    palmTrunks,
    palmCanopies,
    benches,
  ]);

  if (!visible) return null;

  return (
    <group name="UrbanEnvironmentProps" userData={{ exportToGLB: true }}>
      {laneMarkings.length > 0 && (
        <instancedMesh
          ref={refs.laneMarkings}
          args={[boxGeom, mats.markingMat, laneMarkings.length]}
          receiveShadow
        />
      )}
      {crosswalkStripes.length > 0 && (
        <instancedMesh
          ref={refs.crosswalkStripes}
          args={[boxGeom, mats.markingMat, crosswalkStripes.length]}
          receiveShadow
        />
      )}
      {lampPoles.length > 0 && (
        <instancedMesh
          ref={refs.lampPoles}
          args={[cylGeom, mats.lampPoleMat, lampPoles.length]}
          castShadow
        />
      )}
      {lampHeads.length > 0 && (
        <instancedMesh
          ref={refs.lampHeads}
          args={[boxGeom, mats.lampHeadMat, lampHeads.length]}
        />
      )}
      {broadleafTrunks.length > 0 && (
        <instancedMesh
          ref={refs.broadleafTrunks}
          args={[cylGeom, mats.trunkMat, broadleafTrunks.length]}
          castShadow
        />
      )}
      {broadleafCanopies.length > 0 && (
        <instancedMesh
          ref={refs.broadleafCanopies}
          args={[sphereGeom, mats.broadleafMat, broadleafCanopies.length]}
          castShadow
          receiveShadow
        />
      )}
      {ashokaTrunks.length > 0 && (
        <instancedMesh
          ref={refs.ashokaTrunks}
          args={[cylGeom, mats.trunkMat, ashokaTrunks.length]}
          castShadow
        />
      )}
      {ashokaCanopies.length > 0 && (
        <instancedMesh
          ref={refs.ashokaCanopies}
          args={[coneGeom, mats.ashokaMat, ashokaCanopies.length]}
          castShadow
          receiveShadow
        />
      )}
      {palmTrunks.length > 0 && (
        <instancedMesh
          ref={refs.palmTrunks}
          args={[cylGeom, mats.trunkMat, palmTrunks.length]}
          castShadow
        />
      )}
      {palmCanopies.length > 0 && (
        <instancedMesh
          ref={refs.palmCanopies}
          args={[palmCrownGeom, mats.palmMat, palmCanopies.length]}
          castShadow
          receiveShadow
        />
      )}
      {benches.length > 0 && (
        <instancedMesh
          ref={refs.benches}
          args={[boxGeom, mats.benchMat, benches.length]}
          castShadow
        />
      )}
    </group>
  );
}
