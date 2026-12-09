import * as THREE from "three";
import {
  createSeededRng,
  type BuildingBlueprint,
  type SurfaceMaterialKind,
} from "./proceduralEngine.ts";

/**
 * 1 scene unit ≈ 2.18 m horizontally (51000 / 111132).
 * Metric-to-scene scale factor keeps windows, balconies, sunshades, and props proportional to OSM footprints.
 */
export const METER_TO_SCENE = 0.48;

export interface DetailTransform {
  x: number;
  y: number;
  z: number;
  rotY: number;
  sx: number;
  sy: number;
  sz: number;
  /** Optional X tilt (e.g. tilted solar panels) */
  rotX?: number;
}

export interface BuildingSectionMeshSpec {
  geometry: THREE.BufferGeometry;
  materialKind: SurfaceMaterialKind;
  color: string;
}

export interface BuildingDetailSet {
  windowFrames: DetailTransform[];
  windowGlassUnlit: DetailTransform[];
  windowGlassLit: DetailTransform[];
  sunshades: DetailTransform[];
  verticalFins: DetailTransform[];
  balconySlabs: DetailTransform[];
  balconyRails: DetailTransform[];
  waterTanks: DetailTransform[];
  hvacUnits: DetailTransform[];
  solarPanels: DetailTransform[];
  rooftopGreenery: DetailTransform[];
  entranceCanopies: DetailTransform[];
  compoundWalls: DetailTransform[];
}

export interface GeneratedBuildingGeometry {
  sections: BuildingSectionMeshSpec[];
  revealGeometries: THREE.BufferGeometry[];
  plinthGeometry: THREE.BufferGeometry;
  roofGeometry: THREE.BufferGeometry;
  fallbackSilhouetteGeometry: THREE.BufferGeometry;
  details: BuildingDetailSet;
  centroid: THREE.Vector2;
  worldCenter: THREE.Vector3;
  boundingRadius: number;
}

function signedArea2D(pts: THREE.Vector2[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

/**
 * Extracts a clean, non-duplicate, CCW-wound 2D polygon ring from a THREE.Shape.
 */
export function normalizeFootprint2D(shape: THREE.Shape): THREE.Vector2[] {
  const raw = shape.getPoints();
  const pts: THREE.Vector2[] = [];
  for (const p of raw) {
    if (pts.length === 0 || p.distanceTo(pts[pts.length - 1]) > 1e-4) {
      pts.push(p.clone());
    }
  }
  if (pts.length > 1 && pts[0].distanceTo(pts[pts.length - 1]) < 1e-4) {
    pts.pop();
  }
  if (pts.length >= 3 && signedArea2D(pts) < 0) {
    pts.reverse();
  }
  return pts;
}

function computeCentroid(pts: THREE.Vector2[]): THREE.Vector2 {
  const c = new THREE.Vector2();
  if (pts.length === 0) return c;
  for (const p of pts) c.add(p);
  return c.multiplyScalar(1 / pts.length);
}

function makeShapeFromRing(ring: THREE.Vector2[]): THREE.Shape {
  const shape = new THREE.Shape();
  if (ring.length === 0) return shape;
  shape.moveTo(ring[0].x, ring[0].y);
  for (let i = 1; i < ring.length; i++) {
    shape.lineTo(ring[i].x, ring[i].y);
  }
  shape.closePath();
  return shape;
}

function transformRing(
  ring: THREE.Vector2[],
  center: THREE.Vector2,
  scaleX: number,
  scaleY: number,
  offsetX: number,
  offsetY: number
): THREE.Vector2[] {
  return ring.map(
    (p) =>
      new THREE.Vector2(
        center.x + (p.x - center.x) * scaleX + offsetX,
        center.y + (p.y - center.y) * scaleY + offsetY
      )
  );
}

/**
 * Triplanar / architectural box UV projection in world-Y-up space so brick, stone,
 * plaster, and cladding textures stay upright and properly scaled on every wall.
 */
function applyArchitecturalUVs(geometry: THREE.BufferGeometry): void {
  const pos = geometry.getAttribute("position");
  const norm = geometry.getAttribute("normal");
  if (!pos || !norm) return;

  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));

    if (ny > nx && ny > nz) {
      // Roof / horizontal surface
      uvs[i * 2] = x * 0.5;
      uvs[i * 2 + 1] = z * 0.5;
    } else if (nx > nz) {
      // East / West wall
      uvs[i * 2] = z * 0.5;
      uvs[i * 2 + 1] = y * 0.5;
    } else {
      // North / South wall
      uvs[i * 2] = x * 0.5;
      uvs[i * 2 + 1] = y * 0.5;
    }
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
}

function buildExtrudedWorldGeometry(
  ring: THREE.Vector2[],
  yBottom: number,
  yTop: number
): THREE.BufferGeometry {
  const depth = Math.max(0.05, yTop - yBottom);
  const shape = makeShapeFromRing(ring);
  const geom = new THREE.ExtrudeGeometry(shape, {
    steps: 1,
    depth,
    bevelEnabled: false,
  });
  geom.rotateX(-Math.PI / 2);
  geom.translate(0, yBottom, 0);
  geom.computeVertexNormals();
  applyArchitecturalUVs(geom);
  return geom;
}

/**
 * Builds a real 3D parapet ring around the top perimeter of a flat roof.
 */
function buildParapetGeometry(
  ring: THREE.Vector2[],
  yBase: number,
  parapetHeight: number,
  wallThickness = 0.18
): THREE.BufferGeometry {
  if (ring.length < 3 || parapetHeight <= 0.02) {
    return buildExtrudedWorldGeometry(ring, yBase, yBase + 0.12);
  }

  // Create outer shape with an inset hole for authentic recessed roof terrace
  const center = computeCentroid(ring);
  const outer = makeShapeFromRing(ring);

  // Check minimum distance from center to edges so hole doesn't self-intersect on tiny sheds
  let minRadius = Infinity;
  for (const p of ring) {
    minRadius = Math.min(minRadius, p.distanceTo(center));
  }

  if (minRadius > wallThickness * 3.5) {
    const holePts = ring.map((p) => {
      const dir = p.clone().sub(center);
      const len = dir.length();
      const shrink = Math.max(0.35, (len - wallThickness) / len);
      return center.clone().addScaledVector(dir, shrink);
    });
    // Hole must be CW (opposite of CCW outer)
    holePts.reverse();
    const holePath = new THREE.Path();
    holePath.moveTo(holePts[0].x, holePts[0].y);
    for (let i = 1; i < holePts.length; i++) {
      holePath.lineTo(holePts[i].x, holePts[i].y);
    }
    holePath.closePath();
    outer.holes.push(holePath);
  }

  const parapet = new THREE.ExtrudeGeometry(outer, {
    steps: 1,
    depth: parapetHeight,
    bevelEnabled: false,
  });
  parapet.rotateX(-Math.PI / 2);
  parapet.translate(0, yBase, 0);
  parapet.computeVertexNormals();
  applyArchitecturalUVs(parapet);
  return parapet;
}

/**
 * Builds a clean pitched hip or gable roof with overhang over an arbitrary CCW footprint.
 */
function buildSlopedRoofGeometry(
  ring: THREE.Vector2[],
  yBase: number,
  blueprint: BuildingBlueprint
): THREE.BufferGeometry {
  if (ring.length < 3) {
    return buildExtrudedWorldGeometry(ring, yBase, yBase + 0.25);
  }

  const center = computeCentroid(ring);
  const bounds = new THREE.Box2().setFromPoints(ring);
  const spanX = bounds.max.x - bounds.min.x;
  const spanY = bounds.max.y - bounds.min.y;
  const minSpan = Math.min(spanX, spanY);
  const overhang = blueprint.roof.overhang * METER_TO_SCENE;
  const ridgeHeight = Math.max(
    0.55,
    Math.min(3.4, minSpan * blueprint.roof.roofPitch * 0.85)
  );

  // Expand eave perimeter outward cleanly from centroid
  const eavePts = ring.map((p) => {
    const dir = p.clone().sub(center);
    const len = dir.length();
    if (len < 1e-4) return p.clone();
    return p.clone().addScaledVector(dir.normalize(), overhang);
  });

  const positions: number[] = [];
  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };

  // Compute ridge line for rectangular-ish buildings (hip or gable), or apex for irregular polygons
  const isGable = blueprint.roof.roofType === "sloped_gable" && ring.length <= 6;
  const majorHorizontal = spanX >= spanY;
  const ridgeInset = isGable ? 0 : Math.min(minSpan * 0.42, (majorHorizontal ? spanX : spanY) * 0.28);

  const ridgeA = majorHorizontal
    ? new THREE.Vector3(bounds.min.x + ridgeInset, yBase + ridgeHeight, -center.y)
    : new THREE.Vector3(center.x, yBase + ridgeHeight, -(bounds.min.y + ridgeInset));
  const ridgeB = majorHorizontal
    ? new THREE.Vector3(bounds.max.x - ridgeInset, yBase + ridgeHeight, -center.y)
    : new THREE.Vector3(center.x, yBase + ridgeHeight, -(bounds.max.y - ridgeInset));

  const useRidge = minSpan > 2.2 && ridgeA.distanceTo(ridgeB) > 0.6;
  const apex = new THREE.Vector3(center.x, yBase + ridgeHeight, -center.y);

  for (let i = 0; i < eavePts.length; i++) {
    const p0 = eavePts[i];
    const p1 = eavePts[(i + 1) % eavePts.length];
    const v0 = new THREE.Vector3(p0.x, yBase, -p0.y);
    const v1 = new THREE.Vector3(p1.x, yBase, -p1.y);

    if (!useRidge) {
      pushTri(v0, v1, apex);
    } else {
      const midX = (p0.x + p1.x) * 0.5;
      const midZ = -(p0.y + p1.y) * 0.5;
      const dA = Math.hypot(midX - ridgeA.x, midZ - ridgeA.z);
      const dB = Math.hypot(midX - ridgeB.x, midZ - ridgeB.z);
      const rClosest = dA <= dB ? ridgeA : ridgeB;
      pushTri(v0, v1, rClosest);

      // Connect adjacent ridge endpoints when edge spans across ridge
      const d0A = Math.hypot(v0.x - ridgeA.x, v0.z - ridgeA.z);
      const d0B = Math.hypot(v0.x - ridgeB.x, v0.z - ridgeB.z);
      const d1A = Math.hypot(v1.x - ridgeA.x, v1.z - ridgeA.z);
      const d1B = Math.hypot(v1.x - ridgeB.x, v1.z - ridgeB.z);
      const r0 = d0A <= d0B ? ridgeA : ridgeB;
      const r1 = d1A <= d1B ? ridgeA : ridgeB;
      if (r0 !== r1) {
        if (rClosest === ridgeA) {
          pushTri(v1, ridgeB, ridgeA);
        } else {
          pushTri(v0, ridgeA, ridgeB);
        }
      }
    }
    // Soffit underside triangle so looking up from street shows clean roof eave
    const s0 = new THREE.Vector3(ring[i].x, yBase, -ring[i].y);
    const s1 = new THREE.Vector3(
      ring[(i + 1) % ring.length].x,
      yBase,
      -ring[(i + 1) % ring.length].y
    );
    pushTri(v1, v0, s0);
    pushTri(v1, s0, s1);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.computeVertexNormals();
  applyArchitecturalUVs(geom);
  return geom;
}

function emptyDetails(): BuildingDetailSet {
  return {
    windowFrames: [],
    windowGlassUnlit: [],
    windowGlassLit: [],
    sunshades: [],
    verticalFins: [],
    balconySlabs: [],
    balconyRails: [],
    waterTanks: [],
    hvacUnits: [],
    solarPanels: [],
    rooftopGreenery: [],
    entranceCanopies: [],
    compoundWalls: [],
  };
}

/**
 * Generates the complete multi-volume procedural shell, roof, and instanced façade/rooftop details.
 */
export function generateBuildingGeometry(
  shape: THREE.Shape,
  height: number,
  floorCount: number,
  blueprint: BuildingBlueprint
): GeneratedBuildingGeometry {
  const baseRing = normalizeFootprint2D(shape);
  const centroid = computeCentroid(baseRing);
  const rng = createSeededRng(blueprint.seed ^ 0x9e3779b9);

  const bounds = new THREE.Box2().setFromPoints(baseRing);
  const maxSpan = Math.max(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y);
  const boundingRadius = Math.max(maxSpan * 0.65, height * 0.65);
  const worldCenter = new THREE.Vector3(centroid.x, height * 0.5, -centroid.y);

  // Fallback / Far LOD simple silhouette
  const fallbackSilhouetteGeometry = buildExtrudedWorldGeometry(baseRing, 0, height);

  if (baseRing.length < 3) {
    return {
      sections: [
        {
          geometry: fallbackSilhouetteGeometry.clone(),
          materialKind: blueprint.primaryMaterialKind,
          color: blueprint.palette.primary,
        },
      ],
      revealGeometries: [],
      plinthGeometry: fallbackSilhouetteGeometry.clone(),
      roofGeometry: fallbackSilhouetteGeometry.clone(),
      fallbackSilhouetteGeometry,
      details: emptyDetails(),
      centroid,
      worldCenter,
      boundingRadius,
    };
  }

  const plinthH = Math.min(height * 0.14, blueprint.plinthHeight * METER_TO_SCENE);
  const plinthRing = transformRing(baseRing, centroid, 1.015, 1.015, 0, 0);
  const plinthGeometry = buildExtrudedWorldGeometry(plinthRing, 0, plinthH);

  const usableHeight = Math.max(0.5, height - plinthH);
  const floorHeight = usableHeight / Math.max(1, floorCount);

  const sections: BuildingSectionMeshSpec[] = [];
  const revealGeometries: THREE.BufferGeometry[] = [];
  const sectionRings: Array<{
    ring: THREE.Vector2[];
    yStart: number;
    yEnd: number;
    levelStart: number;
    levelEnd: number;
  }> = [];

  for (const sec of blueprint.sections) {
    const yStart = plinthH + sec.levelStart * floorHeight;
    const yEnd = plinthH + sec.levelEnd * floorHeight;
    if (yEnd - yStart < 0.15) continue;

    // Clamp offset so cantilevers stay proportional on small footprints
    const maxOffset = Math.min(maxSpan * 0.08, 0.55);
    const ox = THREE.MathUtils.clamp(sec.offsetX * METER_TO_SCENE, -maxOffset, maxOffset);
    const oy = THREE.MathUtils.clamp(sec.offsetY * METER_TO_SCENE, -maxOffset, maxOffset);

    const secRing = transformRing(baseRing, centroid, sec.scaleX, sec.scaleY, ox, oy);
    const revealH = sec.hasShadowReveal ? Math.min(0.14, floorHeight * 0.1) : 0;
    const bodyTop = Math.max(yStart + 0.1, yEnd - revealH);

    sections.push({
      geometry: buildExtrudedWorldGeometry(secRing, yStart, bodyTop),
      materialKind: sec.materialKind,
      color: sec.color,
    });

    if (revealH > 0.02) {
      const revealRing = transformRing(secRing, centroid, 0.985, 0.985, 0, 0);
      revealGeometries.push(buildExtrudedWorldGeometry(revealRing, bodyTop, yEnd));
    }

    sectionRings.push({
      ring: secRing,
      yStart,
      yEnd,
      levelStart: sec.levelStart,
      levelEnd: sec.levelEnd,
    });
  }

  // Fallback if sections list ended up empty
  const topSection = sectionRings[sectionRings.length - 1] ?? {
    ring: baseRing,
    yStart: plinthH,
    yEnd: height,
    levelStart: 0,
    levelEnd: floorCount,
  };

  // Roof geometry mounted on topSection.ring
  let roofGeometry: THREE.BufferGeometry;
  if (
    blueprint.roof.roofType === "sloped_hip" ||
    blueprint.roof.roofType === "sloped_gable" ||
    blueprint.roof.roofType === "metal_industrial"
  ) {
    roofGeometry = buildSlopedRoofGeometry(topSection.ring, height, blueprint);
  } else {
    const parapetH = blueprint.roof.parapetHeight * METER_TO_SCENE;
    roofGeometry = buildParapetGeometry(topSection.ring, height, parapetH, 0.16);
  }

  // Facade & Rooftop Instanced Details
  const details = emptyDetails();
  const { facade, roof } = blueprint;

  const baySpacingScene = Math.max(0.85, facade.baySpacing * METER_TO_SCENE);
  const winW = Math.max(0.45, facade.windowWidth * METER_TO_SCENE);
  const winH = Math.min(floorHeight * 0.78, Math.max(0.42, facade.windowHeight * METER_TO_SCENE));
  const sillH = Math.min(floorHeight - winH - 0.12, Math.max(0.12, facade.sillHeight * METER_TO_SCENE));
  const recess = Math.max(0.04, facade.recessDepth * METER_TO_SCENE);
  const balconyDepth = Math.min(0.65, facade.balconyDepth * METER_TO_SCENE);

  // Pick longest edge for entrance canopy
  let longestEdgeIdx = 0;
  let longestEdgeLen = 0;
  for (let i = 0; i < baseRing.length; i++) {
    const a = baseRing[i];
    const b = baseRing[(i + 1) % baseRing.length];
    const len = a.distanceTo(b);
    if (len > longestEdgeLen) {
      longestEdgeLen = len;
      longestEdgeIdx = i;
    }
  }

  // Compound wall around Indian independent houses / villas
  if (facade.hasCompoundWall) {
    const wallRing = transformRing(baseRing, centroid, 1.14, 1.14, 0, 0);
    for (let i = 0; i < wallRing.length; i++) {
      const a = wallRing[i];
      const b = wallRing[(i + 1) % wallRing.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const edgeLen = Math.hypot(dx, dy);
      if (edgeLen < 1.2) continue;
      // Leave gate opening on front edge
      const hasGate = i === longestEdgeIdx && edgeLen > 2.8;
      const wallH = 0.65;
      const nx = dy / edgeLen;
      const ny = -dx / edgeLen;
      const rotY = Math.atan2(nx, -ny);
      if (hasGate) {
        const segLen = (edgeLen - 1.4) * 0.5;
        if (segLen > 0.35) {
          const dirX = dx / edgeLen;
          const dirY = dy / edgeLen;
          const c1x = a.x + dirX * (segLen * 0.5);
          const c1y = a.y + dirY * (segLen * 0.5);
          const c2x = b.x - dirX * (segLen * 0.5);
          const c2y = b.y - dirY * (segLen * 0.5);
          details.compoundWalls.push(
            { x: c1x, y: wallH * 0.5, z: -c1y, rotY, sx: segLen, sy: wallH, sz: 0.12 },
            { x: c2x, y: wallH * 0.5, z: -c2y, rotY, sx: segLen, sy: wallH, sz: 0.12 }
          );
        }
      } else {
        details.compoundWalls.push({
          x: (a.x + b.x) * 0.5,
          y: wallH * 0.5,
          z: -(a.y + b.y) * 0.5,
          rotY,
          sx: edgeLen,
          sy: wallH,
          sz: 0.12,
        });
      }
    }
  }

  // Generate windows, balconies, fins, sunshades per section & edge
  for (const sec of sectionRings) {
    const ring = sec.ring;
    const secFloors = Math.max(1, sec.levelEnd - sec.levelStart);
    const secFloorH = (sec.yEnd - sec.yStart) / secFloors;

    for (let edgeIdx = 0; edgeIdx < ring.length; edgeIdx++) {
      const a = ring[edgeIdx];
      const b = ring[(edgeIdx + 1) % ring.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const edgeLen = Math.hypot(dx, dy);

      // Skip tiny chamfer edges
      if (edgeLen < 1.15) continue;

      // CCW winding: outward normal in 2D is (dy, -dx) / len
      const nx = dy / edgeLen;
      const ny = -dx / edgeLen;
      const worldNx = nx;
      const worldNz = -ny;
      const rotY = Math.atan2(worldNx, worldNz);

      // Entrance canopy on ground section longest edge
      if (
        sec.levelStart === 0 &&
        edgeIdx === longestEdgeIdx &&
        facade.hasEntranceCanopy &&
        edgeLen > 2.2
      ) {
        const midX = (a.x + b.x) * 0.5;
        const midY = (a.y + b.y) * 0.5;
        const canopyW = Math.min(edgeLen * 0.42, 2.2);
        const canopyD = 0.72;
        const canopyY = Math.min(sec.yStart + secFloorH * 0.82, height - 0.35);
        details.entranceCanopies.push({
          x: midX + worldNx * (canopyD * 0.5),
          y: canopyY,
          z: -midY + worldNz * (canopyD * 0.5),
          rotY,
          sx: canopyW,
          sy: 0.1,
          sz: canopyD,
        });
      }

      // Vertical architectural fins along edges for luxury/commercial
      if (facade.hasVerticalFins && edgeLen >= 2.2 && sec.levelEnd - sec.levelStart >= 2) {
        const finStep = Math.max(1.1, facade.finSpacing * METER_TO_SCENE);
        const finCount = Math.floor((edgeLen - 0.5) / finStep);
        const secMidY = (sec.yStart + sec.yEnd) * 0.5;
        const secH = sec.yEnd - sec.yStart - 0.12;
        for (let f = 1; f <= finCount; f++) {
          const t = f / (finCount + 1);
          const fx = a.x + dx * t;
          const fy = a.y + dy * t;
          details.verticalFins.push({
            x: fx + worldNx * 0.08,
            y: secMidY,
            z: -fy + worldNz * 0.08,
            rotY,
            sx: 0.07,
            sy: secH,
            sz: 0.18,
          });
        }
      }

      const bayCount = Math.max(1, Math.floor((edgeLen - 0.4) / baySpacingScene));
      const actualWinW = Math.min(winW, (edgeLen - 0.35) / bayCount - 0.14);
      if (actualWinW < 0.28) continue;

      // Determine which bays on this edge get balconies (consistent vertical columns!)
      const bayHasBalcony: boolean[] = Array.from({ length: bayCount }, () => {
        return facade.balconyStyle !== "none" && rng() < facade.balconyProbability;
      });

      for (let fl = 0; fl < secFloors; fl++) {
        const globalLevel = sec.levelStart + fl;
        const floorY = sec.yStart + fl * secFloorH;
        const isGroundFloor = globalLevel === 0;
        const curWinH =
          isGroundFloor && facade.hasGroundStorefront
            ? Math.min(secFloorH * 0.78, winH * 1.25)
            : Math.min(winH, secFloorH * 0.76);
        const curSillH = isGroundFloor && facade.hasGroundStorefront ? 0.14 : sillH;
        const winCenterY = floorY + curSillH + curWinH * 0.5;

        for (let bay = 0; bay < bayCount; bay++) {
          const t = (bay + 0.5) / bayCount;
          const bx = a.x + dx * t;
          const by = a.y + dy * t;

          // Storefront ground floor gets wider glazing
          const w =
            isGroundFloor && facade.hasGroundStorefront
              ? Math.min(actualWinW * 1.28, (edgeLen / bayCount) * 0.85)
              : actualWinW;

          // Frame box slightly proud of facade, glass pane slightly recessed in front of frame back
          const frameDepth = recess * 0.55;
          details.windowFrames.push({
            x: bx + worldNx * (frameDepth * 0.35),
            y: winCenterY,
            z: -by + worldNz * (frameDepth * 0.35),
            rotY,
            sx: w + 0.09,
            sy: curWinH + 0.09,
            sz: frameDepth,
          });

          const isLit = rng() < (isGroundFloor && facade.hasGroundStorefront ? 0.65 : facade.litWindowRatio);
          const glassTarget = isLit ? details.windowGlassLit : details.windowGlassUnlit;
          glassTarget.push({
            x: bx + worldNx * (frameDepth * 0.88),
            y: winCenterY,
            z: -by + worldNz * (frameDepth * 0.88),
            rotY,
            sx: w,
            sy: curWinH,
            sz: 0.03,
          });

          // Horizontal sunshade / Indian chajja
          if (facade.hasSunshades && !isGroundFloor) {
            const shadeD = blueprint.styleFamily === "traditional_indian" ? 0.28 : 0.2;
            details.sunshades.push({
              x: bx + worldNx * (shadeD * 0.5),
              y: winCenterY + curWinH * 0.5 + 0.05,
              z: -by + worldNz * (shadeD * 0.5),
              rotY,
              sx: w + 0.16,
              sy: 0.06,
              sz: shadeD,
            });
          }

          // Projecting balcony (above ground floor, on selected columns)
          if (!isGroundFloor && bayHasBalcony[bay] && edgeLen > 2.4) {
            const balW = Math.min(w + 0.32, (edgeLen / bayCount) * 0.88);
            const slabY = floorY + 0.06;
            const railH = 0.44;
            details.balconySlabs.push({
              x: bx + worldNx * (balconyDepth * 0.5),
              y: slabY,
              z: -by + worldNz * (balconyDepth * 0.5),
              rotY,
              sx: balW,
              sy: 0.1,
              sz: balconyDepth,
            });
            // Front railing bar/parapet
            details.balconyRails.push({
              x: bx + worldNx * (balconyDepth - 0.04),
              y: slabY + 0.05 + railH * 0.5,
              z: -by + worldNz * (balconyDepth - 0.04),
              rotY,
              sx: balW,
              sy: railH,
              sz: facade.balconyStyle === "masonry_indian" ? 0.1 : 0.04,
            });
          }
        }
      }
    }
  }

  // Rooftop props for flat / parapet / terrace roofs
  const isFlat =
    roof.roofType === "flat_parapet" ||
    roof.roofType === "terrace_garden" ||
    roof.roofType === "stepped_crown";

  if (isFlat && maxSpan > 3.2) {
    const topBounds = new THREE.Box2().setFromPoints(topSection.ring);
    const topW = topBounds.max.x - topBounds.min.x;
    const topD = topBounds.max.y - topBounds.min.y;
    const topCx = (topBounds.min.x + topBounds.max.x) * 0.5;
    const topCy = (topBounds.min.y + topBounds.max.y) * 0.5;

    if (roof.hasWaterTank) {
      const tankCount = rng() < 0.45 ? 2 : 1;
      for (let t = 0; t < tankCount; t++) {
        const ox = (rng() - 0.5) * topW * 0.35;
        const oy = (rng() - 0.5) * topD * 0.35;
        details.waterTanks.push({
          x: topCx + ox,
          y: height + 0.42,
          z: -(topCy + oy),
          rotY: 0,
          sx: 0.42,
          sy: 0.65,
          sz: 0.42,
        });
      }
    }

    if (roof.hasHvac) {
      const hvacCount = topW * topD > 60 ? 2 : 1;
      for (let h = 0; h < hvacCount; h++) {
        const ox = (rng() - 0.5) * topW * 0.38;
        const oy = (rng() - 0.5) * topD * 0.38;
        details.hvacUnits.push({
          x: topCx + ox,
          y: height + 0.32,
          z: -(topCy + oy),
          rotY: rng() * Math.PI,
          sx: 0.85,
          sy: 0.52,
          sz: 0.65,
        });
      }
    }

    if (roof.hasSolarPanels && topW > 4 && topD > 4) {
      const panelCols = Math.min(3, Math.max(1, Math.floor(topW / 2.6)));
      for (let p = 0; p < panelCols; p++) {
        const px = topCx + (p - (panelCols - 1) * 0.5) * 1.15;
        details.solarPanels.push({
          x: px,
          y: height + 0.24,
          z: -topCy,
          rotY: 0,
          rotX: -0.35,
          sx: 0.95,
          sy: 0.05,
          sz: 0.72,
        });
      }
    }

    if (roof.hasRooftopGarden && topW > 3.8 && topD > 3.8) {
      details.rooftopGreenery.push({
        x: topCx + topW * 0.16,
        y: height + 0.2,
        z: -(topCy - topD * 0.14),
        rotY: 0,
        sx: Math.min(topW * 0.35, 2.2),
        sy: 0.25,
        sz: Math.min(topD * 0.35, 1.8),
      });
    }
  }

  return {
    sections,
    revealGeometries,
    plinthGeometry,
    roofGeometry,
    fallbackSilhouetteGeometry,
    details,
    centroid,
    worldCenter,
    boundingRadius,
  };
}
