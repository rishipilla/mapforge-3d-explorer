import { useEffect, useRef, useMemo, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useAreaStore } from "@/state/areaStore";
import { Edges, Html } from "@react-three/drei";
import * as THREE from "three";
import { useActionStore } from "@/state/exportStore";
import type { IndoorFeature } from "@/state/areaStore";
import { GLTFExporter } from "three/examples/jsm/Addons.js";
import Car from "./Car";
import SceneErrorBoundary from "./SceneErrorBoundary";
import instanceFleet from "@/api/axios";
import {
  ArchitecturalMaterials,
  getSurfaceMaterial,
  getRoofMaterial,
  getSharedDetailMaterials,
} from "@/materials/buildingMaterials";
import { generateDemoInterior, type InteriorRoom } from "@/geometry/interiorGenerator";
import {
  generateBuildingBlueprint,
  type BuildingBlueprint,
} from "@/architecture/proceduralEngine";
import { generateBuildingGeometry } from "@/architecture/buildingGeometry";
import {
  InstancedCityDetails,
  type BuildingDetailEntry,
} from "./InstancedCityDetails";
import {
  AtmosphereRig,
  StreetFurnitureAndVegetation,
  getGroundPreviewColor,
  useUrbanEnvironmentMaterials,
} from "./CityEnvironment";
import {
  useEnvironmentStore,
  type TimeOfDay,
} from "@/state/environmentStore";
import { getConcreteTexturePair } from "@/materials/textureGenerator";
import { fetchBuildingInformation, type BuildingInformation, type BuildingInfoResult } from "@/services/buildingInfoClient";
import { FLOOR_SEPARATION_DEFAULT, FLOOR_SEPARATION_MAX, FLOOR_SEPARATION_MIN, getExplodedRoofOffset, getFloorBaseY } from "./floorSeparation";

const ROAD_MAT = new THREE.MeshStandardMaterial({ color: "#364253", roughness: 0.92 });
const PATH_MAT = new THREE.MeshStandardMaterial({ color: "#728096", roughness: 0.9 });
const BUILDING_MAT = new THREE.MeshStandardMaterial({ color: "#aeb9c5", roughness: 0.82 });
const BUILDING_ACTIVE_MAT = new THREE.MeshStandardMaterial({ color: "#60a5fa", roughness: 0.62 });
const EXPLODED_SUPPORT_GEOMETRY = new THREE.BoxGeometry(0.14, 1, 0.14);
const EXPLODED_SUPPORT_MATERIAL = new THREE.MeshStandardMaterial({ color: "#64748b", roughness: 0.7, metalness: 0.08 });
const transparentMaterials = new WeakMap<THREE.Material, THREE.Material>();
function transparentMaterial(material: THREE.Material) {
  let ghost = transparentMaterials.get(material);
  if (!ghost) {
    ghost = material.clone();
    ghost.transparent = true;
    ghost.opacity = 0.22;
    ghost.depthWrite = false;
    transparentMaterials.set(material, ghost);
  }
  return ghost;
}
// Opaque ground material used in GLB export
const GROUND_MAT = new THREE.MeshStandardMaterial({ color: "#888888", roughness: 1, metalness: 0 });
// Ghost version shown in the browser preview — same colour, barely visible
const GROUND_PREVIEW_MAT = new THREE.MeshStandardMaterial({ color: "#64748b", roughness: 1, metalness: 0, transparent: true, opacity: 0.34, depthWrite: false });

// ── New feature materials ──────────────────────────────────────────────────
const PARK_MAT    = new THREE.MeshStandardMaterial({ color: "#4a7c59", roughness: 1, metalness: 0 });
const WATER_MAT   = new THREE.MeshStandardMaterial({ color: "#2c5f7a", roughness: 0.3, metalness: 0 });
const FOREST_MAT  = new THREE.MeshStandardMaterial({ color: "#2d5a27", roughness: 1, metalness: 0 });
const RAILWAY_MAT = new THREE.MeshStandardMaterial({ color: "#2a2a2a", roughness: 1, metalness: 0 });
const PILLAR_MAT  = new THREE.MeshStandardMaterial({ color: "#5a5a5a", roughness: 0.8, metalness: 0 });

// ── Y offsets (scene units) ────────────────────────────────────────────────
const BRIDGE_Y           =  3.0;
const PARK_Y             = -0.02;
const WATER_POLYGON_Y    = -0.05;
const WATER_RIBBON_Y     = -0.04;
const FOREST_Y           = -0.01;
const RAILWAY_Y          =  0.02;

// ── Polyline half-widths for new ribbon features ───────────────────────────
const RIVER_HALF_WIDTH   = 4.0;
const STREAM_HALF_WIDTH  = 1.0;
const RAILWAY_HALF_WIDTH = 0.8;

// ── Flat extrude settings (thin slab for ground-level polygons) ────────────
const FLAT_EXTRUDE = { steps: 1, depth: 0.05, bevelEnabled: false } as const;

const MAX_BUILDING_FLOORS = 40;
const DEFAULT_BUILDING_HEIGHT = 10;
const DEFAULT_FLOOR_HEIGHT = 2.8;
const REPORTED_LEVEL_HEIGHT = 2.2;
const FLOOR_SLAB_THICKNESS = 0.3;
const BUILDING_FLOOR_HIGHLIGHT_MAT = new THREE.MeshStandardMaterial({
  color: "#38bdf8",
  roughness: 0.52,
  metalness: 0.04,
  emissive: "#075985",
  emissiveIntensity: 0.16,
});
const INDOOR_ROOM_MAT = new THREE.MeshBasicMaterial({
  color: "#38bdf8",
  transparent: true,
  opacity: 0.3,
  depthWrite: false,
  side: THREE.DoubleSide,
});
const INDOOR_CORRIDOR_MAT = new THREE.MeshBasicMaterial({
  color: "#94a3b8",
  transparent: true,
  opacity: 0.35,
  depthWrite: false,
  side: THREE.DoubleSide,
});
const INDOOR_SELECTED_MAT = new THREE.MeshBasicMaterial({
  color: "#f59e0b",
  transparent: true,
  opacity: 0.55,
  depthWrite: false,
  side: THREE.DoubleSide,
});

type ProjectedIndoorFeature = {
  id: number | string;
  tags: Record<string, string>;
  paths: Array<{ role: string; points: THREE.Vector2[] }>;
  center: THREE.Vector2;
};

function getIndoorFeatureLevels(tags: Record<string, string>): number[] | null {
  if (!tags.level) return null;
  const parsed = tags.level.split(";").flatMap((rawLevel) => {
    const level = rawLevel.trim();
    const range = level.match(/^(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)$/);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      if (!Number.isFinite(start) || !Number.isFinite(end) || Math.abs(end - start) > 40) {
        return [];
      }
      const step = start <= end ? 1 : -1;
      return Array.from(
        { length: Math.floor(Math.abs(end - start)) + 1 },
        (_, index) => Math.round(start + index * step)
      );
    }
    const value = Number(level);
    return Number.isFinite(value) ? [Math.round(value)] : [];
  });
  const unique = [...new Set(parsed)];
  return unique.length > 0 ? unique : null;
}

function makeClosedShape(points: THREE.Vector2[]): THREE.Shape | null {
  if (points.length < 4 || !points[0].equals(points[points.length - 1])) return null;
  const shape = new THREE.Shape();
  shape.moveTo(points[0].x, points[0].y);
  points.slice(1, -1).forEach((point) => shape.lineTo(point.x, point.y));
  shape.closePath();
  return shape;
}

function hasRenderableIndoorGeometry(feature: ProjectedIndoorFeature): boolean {
  const indoor = feature.tags.indoor;
  return feature.paths.some((path) => {
    if (
      (indoor === "room" || indoor === "corridor" || indoor === "ceiling") &&
      path.role === "outer" &&
      makeClosedShape(path.points)
    ) {
      return true;
    }
    if (
      (indoor === "wall" ||
        indoor === "door" ||
        indoor === "window" ||
        Boolean(feature.tags.door) ||
        Boolean(feature.tags.window) ||
        Boolean(feature.tags.entrance)) &&
      path.points.length >= 2
    ) {
      return true;
    }
    return (
      (indoor === "door" || Boolean(feature.tags.door) || Boolean(feature.tags.entrance)) &&
      path.role === "point"
    );
  });
}

function getProceduralPartitionSegments(
  shape: THREE.Shape
): Array<[THREE.Vector2, THREE.Vector2]> {
  const points = shape.getPoints();
  const polygon =
    points[0]?.equals(points[points.length - 1]) ? points.slice(0, -1) : points;
  const bounds = new THREE.Box2().setFromPoints(polygon);
  const segments: Array<[THREE.Vector2, THREE.Vector2]> = [];
  const addPartition = (vertical: boolean, value: number) => {
    const min = vertical ? bounds.min.y : bounds.min.x;
    const max = vertical ? bounds.max.y : bounds.max.x;
    const sampleCount = 128;
    let start: THREE.Vector2 | null = null;
    let lastInside: THREE.Vector2 | null = null;
    const save = () => {
      if (start && lastInside && start.distanceTo(lastInside) > 0.25) {
        segments.push([start, lastInside]);
      }
      start = null;
      lastInside = null;
    };
    for (let index = 0; index <= sampleCount; index += 1) {
      const along = min + ((max - min) * index) / sampleCount;
      const point = vertical
        ? new THREE.Vector2(value, along)
        : new THREE.Vector2(along, value);
      if (isPointInPolygon(point, polygon)) {
        start ??= point;
        lastInside = point;
      } else {
        save();
      }
    }
    save();
  };
  for (let division = 1; division <= 2; division += 1) {
    const fraction = division / 3;
    addPartition(true, bounds.min.x + (bounds.max.x - bounds.min.x) * fraction);
    addPartition(false, bounds.min.y + (bounds.max.y - bounds.min.y) * fraction);
  }
  return segments;
}

function isPointInPolygon(point: THREE.Vector2, polygon: THREE.Vector2[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const a = polygon[index];
    const b = polygon[previous];
    const cross =
      (point.x - a.x) * (b.y - a.y) -
      (point.y - a.y) * (b.x - a.x);
    if (
      Math.abs(cross) < 1e-8 &&
      point.x >= Math.min(a.x, b.x) &&
      point.x <= Math.max(a.x, b.x) &&
      point.y >= Math.min(a.y, b.y) &&
      point.y <= Math.max(a.y, b.y)
    ) {
      return true;
    }
    const intersects =
      (a.y > point.y) !== (b.y > point.y) &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
    if (intersects) inside = !inside;
  }
  return inside;
}

function RoomInformationMarker({
  position,
  title,
  subtitle,
  description,
  source,
  details,
  selected,
  onSelect,
  onClose,
}: {
  position: [number, number, number];
  title: string;
  subtitle: string;
  description?: string;
  source: string;
  details: string[];
  selected: boolean;
  onSelect: () => void;
  onClose: () => void;
}) {
  const { camera } = useThree();
  const markerRef = useRef<THREE.Group>(null!);
  const sampleClock = useRef(0);
  const [hovered, setHovered] = useState(false);
  const [visibilityLevel, setVisibilityLevel] = useState(2);
  const [popupSide, setPopupSide] = useState<"left" | "right">("right");
  const [popupVertical, setPopupVertical] = useState<"above" | "below">("above");

  useFrame((_, delta) => {
    sampleClock.current += delta;
    if (sampleClock.current < 0.3 || !markerRef.current) return;
    sampleClock.current = 0;
    const worldPosition = markerRef.current.getWorldPosition(new THREE.Vector3());
    const distance = camera.position.distanceTo(worldPosition);
    const nextLevel = distance < 80 ? 2 : distance < 140 ? 1 : 0;
    if (nextLevel !== visibilityLevel) setVisibilityLevel(nextLevel);
    if (selected) {
      const projected = worldPosition.clone().project(camera);
      const screenX = (projected.x + 1) * window.innerWidth / 2;
      const screenY = (1 - projected.y) * window.innerHeight / 2;
      const nextSide = screenX > window.innerWidth - 280 ? "left" : "right";
      if (nextSide !== popupSide) setPopupSide(nextSide);
      const nextVertical = screenY < 190 ? "below" : screenY > window.innerHeight - 190 ? "above" : "above";
      if (nextVertical !== popupVertical) setPopupVertical(nextVertical);
    }
  });

  useEffect(() => {
    if (!selected) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && (target.closest(".room-information-popup") || target.closest(".room-information-marker"))) return;
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [selected, onClose]);

  return (
    <group ref={markerRef} position={position}>
      <Html center distanceFactor={24} visible={visibilityLevel > 0 || selected} style={{ pointerEvents: "auto" }}>
        <div className={`room-marker-anchor${visibilityLevel === 1 ? " is-distant" : ""}`} onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
          <button
            type="button"
            className={`room-information-marker${selected ? " is-selected" : ""}`}
            aria-label={`Show information for ${title}`}
            aria-pressed={selected}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => { event.stopPropagation(); selected ? onClose() : onSelect(); }}
          >
            <span />
          </button>
          {hovered && !selected && <div role="tooltip" className="room-marker-tooltip">{title}</div>}
          {selected && (
            <div className={`room-information-popup opens-${popupSide} opens-${popupVertical}`} role="dialog" aria-label={`${title} information`} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
              <button type="button" className="room-information-close" aria-label="Close room information" onClick={onClose}>×</button>
              <div className="room-information-heading">{title}</div>
              <div className="room-information-subtitle">{subtitle}</div>
              <p className="room-information-description">{description || "No description is mapped for this space."}</p>
              {details.map((detail) => <div className="room-information-detail" key={detail}>{detail}</div>)}
              <div className="room-information-source">Source: {source}</div>
            </div>
          )}
        </div>
      </Html>
    </group>
  );
}

function MappedIndoorFeature({
  feature,
  floorLabel,
  selected,
  onSelect,
  onClose,
  floorSurfaceHeight,
  showMarker,
}: {
  feature: ProjectedIndoorFeature;
  floorLabel: string;
  selected: boolean;
  onSelect: () => void;
  onClose: () => void;
  floorSurfaceHeight: number;
  showMarker: boolean;
}) {
  const areaGeometry = useMemo(() => {
    if (
      feature.tags.indoor !== "room" &&
      feature.tags.indoor !== "corridor" &&
      feature.tags.indoor !== "ceiling"
    ) {
      return [];
    }
    return feature.paths.flatMap((path) => {
      if (path.role !== "outer") return [];
      const shape = makeClosedShape(path.points);
      return shape ? [new THREE.ShapeGeometry(shape)] : [];
    });
  }, [feature]);
  const lineGeometry = useMemo(() => {
    const points: THREE.Vector3[] = [];
    for (const path of feature.paths) {
      if (
        feature.tags.indoor === "wall" ||
        path.points.length < 2 ||
        (path.role === "outer" &&
          (feature.tags.indoor === "room" || feature.tags.indoor === "corridor") &&
          makeClosedShape(path.points))
      ) {
        continue;
      }
      for (let index = 1; index < path.points.length; index += 1) {
        const start = path.points[index - 1];
        const end = path.points[index];
        points.push(
          new THREE.Vector3(start.x, floorSurfaceHeight + 0.045, -start.y),
          new THREE.Vector3(end.x, floorSurfaceHeight + 0.045, -end.y)
        );
      }
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    return geometry;
  }, [feature, floorSurfaceHeight]);

  useEffect(() => {
    return () => {
      areaGeometry.forEach((geometry) => geometry.dispose());
      lineGeometry.dispose();
    };
  }, [areaGeometry, lineGeometry]);

  const material = selected
    ? INDOOR_SELECTED_MAT
    : feature.tags.indoor === "corridor"
      ? INDOOR_CORRIDOR_MAT
      : INDOOR_ROOM_MAT;
  const point = feature.paths.find((path) => path.role === "point")?.points[0];
  const hasEntrance =
    Boolean(feature.tags.entrance) ||
    Boolean(feature.tags.door) ||
    feature.tags.indoor === "door";
  const label =
    feature.tags["room:name"] ||
    feature.tags.name ||
    feature.tags.ref ||
    (feature.tags.indoor === "room" ? `Room ${feature.id}` : feature.tags.indoor) ||
    (hasEntrance ? "Building entrance" : "Building element");

  return (
    <group>
      {areaGeometry.map((geometry, index) => (
        <mesh
          key={`area-${index}`}
          geometry={geometry}
          material={material}
          position={[
            0,
            floorSurfaceHeight +
              (feature.tags.indoor === "ceiling" ? 2.5 : 0.025),
            0,
          ]}
          rotation={[-Math.PI / 2, 0, 0]}
          onClick={(event) => {
            event.stopPropagation();
            onSelect();
          }}
        />
      ))}
      {lineGeometry.getAttribute("position").count > 0 && (
        <lineSegments geometry={lineGeometry}>
          <lineBasicMaterial color="#0f5d86" />
        </lineSegments>
      )}
      {feature.tags.indoor === "wall" &&
        feature.paths.flatMap((path) =>
          path.points.slice(1).map((end, index) => {
            const start = path.points[index];
            const dx = end.x - start.x;
            const dy = end.y - start.y;
            const length = Math.hypot(dx, dy);
            return length > 0 ? (
              <mesh
                key={`wall-${index}`}
                position={[
                  (start.x + end.x) / 2,
                  floorSurfaceHeight + 1.25,
                  -(start.y + end.y) / 2,
                ]}
                rotation={[0, Math.atan2(dy, dx), 0]}
              >
                <boxGeometry args={[length, 2.5, 0.12]} />
                <meshStandardMaterial color="#d1d5db" roughness={0.85} />
              </mesh>
            ) : null;
          })
        )}
      {hasEntrance && point && (
        <mesh position={[point.x, floorSurfaceHeight + 0.12, -point.y]}>
          <sphereGeometry args={[0.12, 8, 6]} />
          <meshBasicMaterial color="#fbbf24" />
        </mesh>
      )}
      {showMarker && ((feature.tags.indoor === "room" || feature.tags.indoor === "corridor") || hasEntrance || feature.tags.indoor === "window" || feature.tags.indoor === "door") && (
        <RoomInformationMarker
          position={[feature.center.x, floorSurfaceHeight + 0.11, -feature.center.y]}
          title={label}
          subtitle={`${feature.tags.indoor || (hasEntrance ? "entrance" : "building element")} · Floor ${floorLabel}`}
          description={feature.tags.description}
          source="OpenStreetMap"
          details={[feature.tags.width && `Width: ${feature.tags.width} m`, feature.tags.length && `Length: ${feature.tags.length} m`].filter(Boolean) as string[]}
          selected={selected}
          onSelect={onSelect}
          onClose={onClose}
        />
      )}
    </group>
  );
}

function ProceduralInterior({
  shape,
  floorSurfaceHeight,
  floorLevel,
  selectedRoomId,
  onRoomSelect,
  onRoomClose,
  showRoomMarkers,
  showRooms = true,
  showFurniture = true,
}: {
  shape: THREE.Shape;
  floorSurfaceHeight: number;
  floorLevel: number;
  selectedRoomId?: string | number | null;
  onRoomSelect?: (room: InteriorRoom | null) => void;
  onRoomClose?: () => void;
  showRoomMarkers: boolean;
  showRooms?: boolean;
  showFurniture?: boolean;
}) {
  const { rooms, wallSegments, furnitureItems } = useMemo(
    () => generateDemoInterior(shape, floorLevel),
    [shape, floorLevel]
  );

  return (
    <group userData={{ exportToGLB: true }}>
      {/* Selectable Room Floor Surfaces with warm wood/tinted finish */}
      {showRooms && rooms.map((room) => {
        const isSelected = selectedRoomId === room.id;
        return (
          <group key={room.id}>
            <mesh
              position={[0, floorSurfaceHeight + 0.02, 0]}
              rotation={[-Math.PI / 2, 0, 0]}
              onClick={(e) => {
                e.stopPropagation();
                onRoomSelect?.(room);
              }}
            >
              <shapeGeometry args={[room.shape]} />
              <meshStandardMaterial
                color={isSelected ? "#38bdf8" : room.color}
                roughness={0.65}
                transparent
                opacity={isSelected ? 0.65 : 0.28}
                depthWrite={false}
              />
            </mesh>
            {showRoomMarkers && (
              <RoomInformationMarker
                position={[room.center.x, floorSurfaceHeight + 0.18, -room.center.y]}
                title={room.name}
                subtitle={`${room.type} · Floor ${floorLevel < 0 ? `B${Math.abs(floorLevel)}` : floorLevel === 0 ? "G" : floorLevel}`}
                description="This room is part of an illustrative procedural interior, not a verified floor plan."
                source="Simulated architectural layout"
                details={[`${room.furniture.length} illustrative furniture items`]}
                selected={isSelected}
                onSelect={() => onRoomSelect?.(room)}
                onClose={() => onRoomClose?.()}
              />
            )}
          </group>
        );
      })}

      {/* Architectural Partition Walls with Doorways */}
      {wallSegments.map(([start, end], index) => {
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const length = Math.hypot(dx, dy);
        if (length < 0.1) return null;
        const wallHeight = 2.4;
        return (
          <mesh
            key={`wall-${index}`}
            position={[
              (start.x + end.x) / 2,
              floorSurfaceHeight + wallHeight / 2,
              -(start.y + end.y) / 2,
            ]}
            rotation={[0, Math.atan2(dy, dx), 0]}
            userData={{ exportToGLB: true }}
          >
            <boxGeometry args={[length, wallHeight, 0.12]} />
            <meshStandardMaterial
              color="#e2e8f0"
              roughness={0.88}
              metalness={0.02}
            />
          </mesh>
        );
      })}

      {/* Architectural Low-Poly Furniture (Tables, Chairs, Desks, Sofas, Plants) */}
      {showFurniture && furnitureItems.map((item) => (
        <mesh
          key={item.id}
          position={[
            item.position[0],
            floorSurfaceHeight + item.position[1],
            item.position[2],
          ]}
          rotation={[0, item.rotation, 0]}
          userData={{ exportToGLB: true }}
        >
          <boxGeometry args={item.size} />
          <meshStandardMaterial
            color={item.color}
            roughness={item.type === "plant" ? 0.9 : 0.6}
            metalness={item.type === "chair" ? 0.3 : 0.05}
          />
        </mesh>
      ))}
    </group>
  );
}

function distanceToSegment(point: THREE.Vector2, start: THREE.Vector2, end: THREE.Vector2) {
  const segment = end.clone().sub(start);
  const lengthSquared = segment.lengthSq();
  if (lengthSquared === 0) return point.distanceTo(start);
  const fraction = THREE.MathUtils.clamp(
    point.clone().sub(start).dot(segment) / lengthSquared,
    0,
    1
  );
  return point.distanceTo(start.clone().addScaledVector(segment, fraction));
}

function FirstPersonWalkthrough({
  shape,
  floorLevel,
  floorHeight,
  wallSegments,
  onExit,
}: {
  shape: THREE.Shape;
  floorLevel: number;
  floorHeight: number;
  wallSegments: Array<[THREE.Vector2, THREE.Vector2]>;
  onExit: () => void;
}) {
  const { camera, gl } = useThree();
  const keys = useRef(new Set<string>());
  const yaw = useRef(0);
  const pitch = useRef(0);
  const position = useRef(new THREE.Vector3());
  const jumpVelocity = useRef(0);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const outline = useMemo(() => {
    const points = shape.getPoints();
    return points[0]?.equals(points[points.length - 1]) ? points.slice(0, -1) : points;
  }, [shape]);
  const centroid = useMemo(() => {
    if (!outline.length) return new THREE.Vector2();
    const bounds = new THREE.Box2().setFromPoints(outline);
    let best = new THREE.Vector2().addVectors(bounds.min, bounds.max).multiplyScalar(0.5);
    let bestClearance = -1;
    for (let row = 1; row < 12; row++) for (let col = 1; col < 12; col++) {
      const candidate = new THREE.Vector2(
        THREE.MathUtils.lerp(bounds.min.x, bounds.max.x, col / 12),
        THREE.MathUtils.lerp(bounds.min.y, bounds.max.y, row / 12),
      );
      if (!isPointInPolygon(candidate, outline)) continue;
      const clearance = Math.min(...outline.map((point, index) => distanceToSegment(candidate, point, outline[(index + 1) % outline.length])));
      if (clearance > bestClearance) { best = candidate; bestClearance = clearance; }
    }
    return best;
  }, [outline]);

  useEffect(() => {
    const floorY = floorLevel * floorHeight;
    position.current.set(centroid.x, floorY + 1.65, -centroid.y);
    camera.position.copy(position.current);
    camera.rotation.order = "YXZ";
    camera.rotation.set(0, yaw.current, 0);

    const element = gl.domElement;
    const handleClick = () => {
      if (document.pointerLockElement !== element) {
        void element.requestPointerLock().catch(() => undefined);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift", " "].includes(key)) {
        event.preventDefault();
        keys.current.add(key);
      }
      if (key === "escape") {
        if (document.pointerLockElement === element) document.exitPointerLock();
        onExitRef.current();
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => keys.current.delete(event.key.toLowerCase());
    const handleMouseMove = (event: MouseEvent) => {
      if (document.pointerLockElement !== element) return;
      yaw.current -= event.movementX * 0.002;
      pitch.current = THREE.MathUtils.clamp(
        pitch.current - event.movementY * 0.002,
        -Math.PI / 2.4,
        Math.PI / 2.4
      );
    };
    let lastTouch: { x: number; y: number } | null = null;
    const handleTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (touch) lastTouch = { x: touch.clientX, y: touch.clientY };
    };
    const handleTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch || !lastTouch) return;
      yaw.current -= (touch.clientX - lastTouch.x) * 0.006;
      pitch.current = THREE.MathUtils.clamp(pitch.current - (touch.clientY - lastTouch.y) * 0.006, -Math.PI / 2.4, Math.PI / 2.4);
      lastTouch = { x: touch.clientX, y: touch.clientY };
    };
    const handleTouchEnd = () => { lastTouch = null; };
    element.addEventListener("click", handleClick);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    document.addEventListener("mousemove", handleMouseMove);
    element.addEventListener("touchstart", handleTouchStart, { passive: true });
    element.addEventListener("touchmove", handleTouchMove, { passive: true });
    element.addEventListener("touchend", handleTouchEnd);
    return () => {
      element.removeEventListener("click", handleClick);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      document.removeEventListener("mousemove", handleMouseMove);
      element.removeEventListener("touchstart", handleTouchStart);
      element.removeEventListener("touchmove", handleTouchMove);
      element.removeEventListener("touchend", handleTouchEnd);
      keys.current.clear();
      if (document.pointerLockElement === element) document.exitPointerLock();
    };
  }, [camera, centroid, floorHeight, floorLevel, gl]);

  useFrame((_, delta) => {
    const input = keys.current;
    const forwardInput = Number(input.has("w") || input.has("arrowup")) -
      Number(input.has("s") || input.has("arrowdown"));
    const sideInput = Number(input.has("d") || input.has("arrowright")) -
      Number(input.has("a") || input.has("arrowleft"));
    const forward = new THREE.Vector3(-Math.sin(yaw.current), 0, -Math.cos(yaw.current));
    const right = new THREE.Vector3(Math.cos(yaw.current), 0, -Math.sin(yaw.current));
    const movement = forward.multiplyScalar(forwardInput).addScaledVector(right, sideInput);
    if (movement.lengthSq() > 0) {
      const speed = input.has("shift") ? 6 : 3;
      movement.normalize().multiplyScalar(speed * Math.min(delta, 0.05));
      const candidate = position.current.clone().add(movement);
      const localPoint = new THREE.Vector2(candidate.x, -candidate.z);
      const inside =
        isPointInPolygon(localPoint, outline) &&
        outline.every((point, index) => {
          const next = outline[(index + 1) % outline.length];
          return distanceToSegment(localPoint, point, next) >= 0.3;
        });
      const hitsWall = wallSegments.some(
        ([start, end]) => distanceToSegment(localPoint, start, end) < 0.28
      );
      if (inside && !hitsWall) position.current.copy(candidate);
    }
    const floorY = floorLevel * floorHeight + 1.65;
    if (input.has(" ") && position.current.y <= floorY + 0.01 && jumpVelocity.current === 0) {
      jumpVelocity.current = 4.5;
    }
    if (jumpVelocity.current !== 0 || position.current.y > floorY) {
      jumpVelocity.current -= 12 * Math.min(delta, 0.05);
      position.current.y = Math.max(floorY, position.current.y + jumpVelocity.current * Math.min(delta, 0.05));
      if (position.current.y === floorY) jumpVelocity.current = 0;
    }
    camera.position.copy(position.current);
    camera.rotation.order = "YXZ";
    camera.rotation.set(pitch.current, yaw.current, 0);
  });

  return (
    <Html fullscreen zIndexRange={[30, 0]} style={{ pointerEvents: "none" }}>
      <div style={{ position: "absolute", left: 18, bottom: 24, display: "grid", gridTemplateColumns: "repeat(3, 48px)", gap: 5, pointerEvents: "auto", touchAction: "none" }}>
        {[ ["", "w"], ["a", "a"], ["s", "s"], ["d", "d"] ].map(([label, key]) => (
          <button key={key} aria-label={`Move ${key}`} onPointerDown={(event) => { event.preventDefault(); keys.current.add(key); }} onPointerUp={() => keys.current.delete(key)} onPointerLeave={() => keys.current.delete(key)} style={{ gridColumn: key === "w" ? 2 : undefined, width: 48, height: 44, border: "1px solid #ffffff80", borderRadius: 10, background: "#0f172acc", color: "white", fontSize: 16, touchAction: "none" }}>{label || "▲"}</button>
        ))}
        <button aria-label="Jump" onPointerDown={() => keys.current.add(" ")} onPointerUp={() => keys.current.delete(" ")} style={{ gridColumn: 2, width: 48, height: 38, border: "1px solid #ffffff80", borderRadius: 10, background: "#0f172acc", color: "white", fontSize: 11, touchAction: "none" }}>Jump</button>
      </div>
    </Html>
  );
}

function parseOsmHeight(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const match = String(value).trim().match(/^(\d+(?:\.\d+)?)\s*(m|meter|meters|ft|feet|')?$/i);
  if (!match) return null;
  const parsed = Number(match[1]);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return match[2]?.toLowerCase().startsWith("f") || match[2] === "'"
    ? parsed * 0.3048
    : parsed;
}

function parseOsmLevels(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const parsed = Number(String(value).trim());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function formatMeters(value: number): string {
  return `${Number(value.toFixed(1))} m`;
}

function formatOsmAddress(tags: Record<string, string | undefined>): string | undefined {
  const full = tags["addr:full"];
  if (full) return full;
  const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
  return [street, tags["addr:suburb"] || tags["addr:city"] || tags["addr:town"] || tags["addr:village"], tags["addr:postcode"], tags["addr:country"]]
    .filter(Boolean).join(", ") || undefined;
}

function BuildingFloor({
  shape,
  floorIndex,
  floorLevel,
  floorLabel,
  floorHeight,
  separationRatio,
  exploded,
  active,
  highlighted,
  floorMaterial,
  transparent,
  indoorFeatures,
  showIndoorData,
  showProceduralInterior,
  showRoomMarkers,
  selectedRoomId,
  onRoomSelect,
  onHover,
  onPointerMove,
  onPointerOut,
  onClick,
  labelPosition,
  labelDistanceFactor,
}: {
  shape: THREE.Shape;
  floorIndex: number;
  floorLevel: number;
  floorLabel: string;
  floorHeight: number;
  separationRatio: number;
  exploded: boolean;
  active: boolean;
  highlighted: boolean;
  floorMaterial?: THREE.Material;
  transparent: boolean;
  indoorFeatures: ProjectedIndoorFeature[];
  showIndoorData: boolean;
  showProceduralInterior: boolean;
  showRoomMarkers: boolean;
  selectedRoomId: number | string | null;
  onRoomSelect: (feature: ProjectedIndoorFeature | InteriorRoom | null) => void;
  onHover: (event: any) => void;
  onPointerMove: (event: any) => void;
  onPointerOut: (event: any) => void;
  onClick: (event: any) => void;
  labelPosition: [number, number, number];
  labelDistanceFactor: number;
}) {
  const floorRef = useRef<THREE.Group>(null!);
  const floorSurfaceHeight = FLOOR_SLAB_THICKNESS;
  const extrudeSettings = useMemo(
    () => ({ steps: 1, depth: FLOOR_SLAB_THICKNESS, bevelEnabled: false }),
    []
  );

  useFrame((_, delta) => {
    if (!floorRef.current) return;
    const targetY = getFloorBaseY(floorLevel, floorIndex, floorHeight, separationRatio, exploded);
    floorRef.current.position.y = THREE.MathUtils.damp(
      floorRef.current.position.y,
      targetY,
      12,
      delta
    );
  });

  return (
    <group ref={floorRef} position={[0, floorLevel * floorHeight, 0]}>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        castShadow
        receiveShadow
        material={transparent
          ? transparentMaterial(highlighted ? BUILDING_FLOOR_HIGHLIGHT_MAT : floorMaterial ?? ArchitecturalMaterials.Concrete())
          : highlighted
            ? BUILDING_FLOOR_HIGHLIGHT_MAT
            : active && floorMaterial
              ? floorMaterial
              : active
                ? BUILDING_ACTIVE_MAT
                : ArchitecturalMaterials.Concrete()
        }
        onPointerOver={onHover}
        onPointerMove={onPointerMove}
        onPointerOut={onPointerOut}
        onClick={onClick}
      >
        <extrudeGeometry args={[shape, extrudeSettings]} />
        <Edges threshold={18} color={highlighted ? "#075985" : "#334155"} />
      </mesh>
      {showIndoorData &&
        indoorFeatures
          .filter((feature) => {
            const levels = getIndoorFeatureLevels(feature.tags);
            return levels === null ? floorLevel === 0 : levels.includes(floorLevel);
          })
          .map((feature) => (
            <MappedIndoorFeature
              key={`${feature.id}-${floorLevel}`}
              feature={feature}
              floorLabel={floorLabel}
              selected={selectedRoomId === feature.id}
              onSelect={() => onRoomSelect(feature)}
              onClose={() => onRoomSelect(null)}
              floorSurfaceHeight={floorSurfaceHeight}
              showMarker={showRoomMarkers}
            />
          ))}
      {showProceduralInterior && (
        <ProceduralInterior
          shape={shape}
          floorSurfaceHeight={floorSurfaceHeight}
          floorLevel={floorLevel}
          selectedRoomId={selectedRoomId}
          onRoomSelect={onRoomSelect}
          onRoomClose={() => onRoomSelect(null)}
          showRoomMarkers={showRoomMarkers}
          showRooms={!indoorFeatures.some((feature) => feature.tags.indoor === "room" && hasRenderableIndoorGeometry(feature))}
          showFurniture={!indoorFeatures.some((feature) => feature.tags.indoor === "room" && hasRenderableIndoorGeometry(feature))}
        />
      )}
      {exploded && (
        <Html
          position={labelPosition}
          center
          distanceFactor={labelDistanceFactor * 1.35}
          style={{ pointerEvents: "none" }}
        >
          <div
            style={{
              padding: "3px 7px",
              borderRadius: "5px",
              color: "#ffffff",
              background: "rgba(15, 23, 42, 0.88)",
              border: "1px solid rgba(56, 189, 248, 0.8)",
              font: "600 11px system-ui, sans-serif",
              whiteSpace: "nowrap",
              boxShadow: "0 2px 8px rgba(0,0,0,0.25)",
            }}
          >
            Floor {floorLabel}
          </div>
        </Html>
      )}
    </group>
  );
}

function Building({
  shape,
  height,
  floorCount,
  reportedFloorCount,
  heightIsEstimated,
  floorCountIsEstimated,
  blueprint,
  generatedGeom,
  timeOfDay,
  onFloorViewActiveChange,
  indoorFeatures,
  indoorDataStatus,
  indoorDataError,
  onIndoorDataRetry,
  cameraView,
  onCameraViewChange,
  activeWalkthroughFloor,
  onWalkthroughFloorChange,
  buildingId,
  osmId,
  osmType,
  latitude,
  longitude,
  isSelected,
  inspectorOpen,
  onInspectorOpenChange,
  onSelect,
  tags,
}: {
  shape: THREE.Shape;
  height: number;
  floorCount: number;
  reportedFloorCount: number | null;
  heightIsEstimated: boolean;
  floorCountIsEstimated: boolean;
  blueprint: BuildingBlueprint;
  generatedGeom: ReturnType<typeof generateBuildingGeometry>;
  timeOfDay: TimeOfDay;
  onFloorViewActiveChange: (buildingId: string, active: boolean) => void;
  indoorFeatures: ProjectedIndoorFeature[];
  indoorDataStatus: "idle" | "loading" | "loaded" | "error";
  indoorDataError: string;
  onIndoorDataRetry: () => void;
  cameraView: "orbit" | "topdown" | "walkthrough";
  onCameraViewChange: (view: "orbit" | "topdown" | "walkthrough") => void;
  activeWalkthroughFloor: number;
  onWalkthroughFloorChange: (level: number) => void;
  buildingId: string;
  osmId: number;
  osmType: "way" | "relation";
  latitude: number;
  longitude: number;
  isSelected: boolean;
  inspectorOpen: boolean;
  onInspectorOpenChange: (open: boolean) => void;
  onSelect: (id: string | null) => void;
  tags: any;
}) {
  const { camera } = useThree();
  const setAction = useActionStore((state) => state.setAction);
  const setExportType = useActionStore((state) => state.setExportType);
  const [hovered, setHovered] = useState(false);
  const [isFarLod, setIsFarLod] = useState(false);
  const [viewMode, setViewMode] = useState<"building" | "floor" | "exploded" | "highlight" | "transparent" | "cutaway">("building");
  const [explorationActive, setExplorationActive] = useState(false);
  const [showFloorGeometry, setShowFloorGeometry] = useState(false);
  const [selectedFloor, setSelectedFloor] = useState<number | null>(null);
  const [selectedRoom, setSelectedRoom] = useState<ProjectedIndoorFeature | InteriorRoom | null>(null);
  const [floorGapRatio, setFloorGapRatio] = useState(FLOOR_SEPARATION_DEFAULT);
  const [showIndoorData, setShowIndoorData] = useState(false);
  const [showProceduralInterior, setShowProceduralInterior] = useState(false);
  const [hoverPos, setHoverPos] = useState<THREE.Vector3 | null>(null);
  const [showTranslations, setShowTranslations] = useState(false);
  const [showAdditionalInfo, setShowAdditionalInfo] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<"information" | "controls">("information");
  const inspectorTabPanelRef = useRef<HTMLDivElement>(null);
  const [inspectorScrollPositions, setInspectorScrollPositions] = useState({ information: 0, controls: 0 });
  const explodedRoofRef = useRef<THREE.Group>(null!);
  const [buildingInfoStatus, setBuildingInfoStatus] = useState<BuildingInfoResult["status"] | "loading" | "idle">("idle");
  const [buildingInfoMessage, setBuildingInfoMessage] = useState("Select this building to check for external information.");
  const [externalBuildingInfo, setExternalBuildingInfo] = useState<BuildingInformation | null>(null);
  const [buildingInfoRetry, setBuildingInfoRetry] = useState(0);

  useEffect(() => {
    if (inspectorTabPanelRef.current) inspectorTabPanelRef.current.scrollTop = inspectorScrollPositions[inspectorTab];
  }, [inspectorTab, inspectorScrollPositions]);

  useEffect(() => {
    if (!isSelected) return;
    let active = true;
    setBuildingInfoStatus("loading");
    setBuildingInfoMessage("Checking for additional building information…");
    const address = formatOsmAddress(tags);
    const metadata = Object.fromEntries(Object.entries(tags)
      .filter((entry): entry is [string, string] => typeof entry[1] === "string")
      .slice(0, 40)
      .map(([key, value]) => [key.slice(0, 80), value.slice(0, 300)]));
    void fetchBuildingInformation({ osmType, osmId, latitude, longitude, address, metadata }, undefined, buildingInfoRetry > 0)
      .then((result) => {
        if (!active) return;
        setBuildingInfoStatus(result.status);
        setBuildingInfoMessage(result.message || (result.status === "loaded" ? "Additional information loaded." : "No additional provider information is available."));
        setExternalBuildingInfo(result.information);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setBuildingInfoStatus("error");
        setBuildingInfoMessage(error instanceof Error ? error.message : "Building information could not be loaded.");
        setExternalBuildingInfo(null);
      });
    return () => { active = false; };
  }, [isSelected, osmType, osmId, latitude, longitude, tags, buildingInfoRetry]);

  useEffect(() => {
    if (!isSelected || !inspectorOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && (target.closest(".building-inspector-panel") || target.closest(".room-information-marker") || target.closest(".room-information-popup"))) return;
      onInspectorOpenChange(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (selectedRoom) setSelectedRoom(null);
      else onInspectorOpenChange(false);
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isSelected, inspectorOpen, selectedRoom, onInspectorOpenChange]);

  const isHighlighted = hovered || isSelected;
  const plinthMat = useMemo(
    () =>
      getSurfaceMaterial(
        "architectural_concrete",
        blueprint.palette.plinth,
        isHighlighted
      ),
    [blueprint.palette.plinth, isHighlighted]
  );
  const roofMat = useMemo(
    () => getRoofMaterial(blueprint, isHighlighted),
    [blueprint, isHighlighted]
  );
  const revealMat = useMemo(
    () => getSharedDetailMaterials(timeOfDay).shadowReveal,
    [timeOfDay]
  );
  const primarySectionMat = useMemo(
    () =>
      getSurfaceMaterial(
        blueprint.primaryMaterialKind,
        blueprint.palette.primary,
        isHighlighted
      ),
    [blueprint.primaryMaterialKind, blueprint.palette.primary, isHighlighted]
  );
  const floorHeight = height / floorCount;
  const exploded = viewMode === "exploded";
  const showModeFloors = viewMode === "floor" || viewMode === "exploded" || viewMode === "highlight" || viewMode === "transparent" || viewMode === "cutaway" || (viewMode === "building" && showFloorGeometry);
  const transparentShell = viewMode === "transparent";
  const explodedSupports = useMemo(() => {
    const points = shape.getPoints();
    const center = points.reduce((sum, point) => sum.add(point), new THREE.Vector2()).multiplyScalar(1 / Math.max(1, points.length));
    const quadrants = [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const;
    return quadrants.map(([sx, sy]) => {
      const point = points.filter((candidate) => Math.sign(candidate.x - center.x) === sx && Math.sign(candidate.y - center.y) === sy)
        .sort((a, b) => b.distanceToSquared(center) - a.distanceToSquared(center))[0] ?? center;
      return [center.x + (point.x - center.x) * 0.88, center.y + (point.y - center.y) * 0.88] as const;
    });
  }, [shape]);

  useEffect(() => {
    onFloorViewActiveChange(buildingId, showFloorGeometry);
    return () => onFloorViewActiveChange(buildingId, false);
  }, [buildingId, showFloorGeometry, onFloorViewActiveChange]);

  const lodTick = useRef(blueprint.seed % 24);
  useFrame(() => {
    lodTick.current = (lodTick.current + 1) % 24;
    if (lodTick.current !== 0) return;
    if (isSelected || hovered) {
      if (isFarLod) setIsFarLod(false);
      return;
    }
    const dist =
      camera.position.distanceTo(generatedGeom.worldCenter) -
      generatedGeom.boundingRadius;
    const far = dist > 560;
    if (far !== isFarLod) setIsFarLod(far);
  });
  useFrame((_, delta) => {
    if (!explodedRoofRef.current) return;
    const targetY = exploded ? getExplodedRoofOffset(floorCount, floorHeight, floorGapRatio) : 0;
    explodedRoofRef.current.position.y = THREE.MathUtils.damp(explodedRoofRef.current.position.y, targetY, 12, delta);
  });
  const floorLevels = useMemo(() => {
    const mappedLevels = indoorFeatures.flatMap(
      (feature) => getIndoorFeatureLevels(feature.tags) ?? []
    );
    const minLevel = Math.min(0, ...mappedLevels);
    const maxLevel = Math.max(floorCount - 1, ...mappedLevels);
    const count = Math.min(MAX_BUILDING_FLOORS, maxLevel - minLevel + 1);
    return Array.from({ length: count }, (_, index) => minLevel + index);
  }, [floorCount, indoorFeatures]);
  const mappedFeatureCount = indoorFeatures.filter((feature) => {
    return hasRenderableIndoorGeometry(feature);
  }).length;
  const hasMappedWalls = indoorFeatures.some(
    (feature) => feature.tags.indoor === "wall" && hasRenderableIndoorGeometry(feature)
  );
  const roomCount = (level: number) =>
    indoorFeatures.filter((feature) => {
      if (feature.tags.indoor !== "room") return false;
      if (!hasRenderableIndoorGeometry(feature)) return false;
      const levels = getIndoorFeatureLevels(feature.tags);
      return levels === null ? level === 0 : levels.includes(level);
    }).length;
  const floorLabel = (level: number) =>
    level < 0 ? `B${Math.abs(level)}` : level === 0 ? "G" : String(level);
  const buildingExtrudeSettings = useMemo(
    () => ({ steps: 1, depth: height, bevelEnabled: false }),
    [height]
  );
  const labelPosition = useMemo<[number, number, number]>(() => {
    const points = shape.getPoints();
    const bounds = points.reduce(
      (result, point) => ({
        minX: Math.min(result.minX, point.x),
        maxX: Math.max(result.maxX, point.x),
        minY: Math.min(result.minY, point.y),
        maxY: Math.max(result.maxY, point.y),
      }),
      { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity }
    );
    return [
      bounds.maxX + 0.8,
      floorHeight + 0.15,
      -(bounds.minY + bounds.maxY) / 2,
    ];
  }, [shape, floorHeight]);

  useEffect(() => {
    if (!isSelected) {
      setViewMode("building");
      setExplorationActive(false);
      setSelectedRoom(null);
      setSelectedFloor(null);
      setShowIndoorData(false);
      setShowProceduralInterior(false);
    }
    if (
      showFloorGeometry &&
      viewMode === "building" &&
      !showIndoorData &&
      !showProceduralInterior
    ) {
      const collapseTimer = window.setTimeout(() => setShowFloorGeometry(false), 550);
      return () => window.clearTimeout(collapseTimer);
    }
  }, [isSelected, viewMode, showFloorGeometry, showIndoorData, showProceduralInterior]);

  const handleFloorClick = (floorIndex: number, event: any) => {
    event.stopPropagation();
    if (!isSelected) {
      onSelect(buildingId);
    }
    setExplorationActive(true);
    setSelectedFloor(floorIndex);
    onWalkthroughFloorChange(floorIndex);
    setViewMode("floor");
    setShowFloorGeometry(true);
  };

  return (
    <group userData={{ exportToGLB: true, buildingTags: tags }}>
      {showModeFloors ? (
        <>
        {floorLevels.map((floorLevel, floorIndex) => (
          (viewMode !== "floor" || selectedFloor === floorLevel) && (
          <BuildingFloor
            key={floorLevel}
            shape={shape}
            floorIndex={floorIndex}
            floorLevel={floorLevel}
            floorLabel={floorLabel(floorLevel)}
            floorHeight={floorHeight}
            separationRatio={floorGapRatio}
            exploded={exploded}
            active={hovered || isSelected}
            highlighted={selectedFloor === floorLevel}
            floorMaterial={primarySectionMat}
            transparent={transparentShell}
            indoorFeatures={indoorFeatures}
            showIndoorData={showIndoorData}
            showProceduralInterior={showProceduralInterior}
            showRoomMarkers={selectedFloor === null ? floorLevel === 0 : selectedFloor === floorLevel}
            selectedRoomId={selectedRoom?.id ?? null}
            onRoomSelect={(feature) => {
              setSelectedRoom(feature);
              if (feature) {
                setSelectedFloor(floorLevel);
                onWalkthroughFloorChange(floorLevel);
              }
            }}
            onHover={(event) => {
              setHovered(true);
              event.stopPropagation();
            }}
            onPointerMove={(event) => {
              setHoverPos(event.point.clone());
              event.stopPropagation();
            }}
            onPointerOut={(event) => {
              setHovered(false);
              event.stopPropagation();
            }}
            onClick={(event) => handleFloorClick(floorLevel, event)}
            labelPosition={labelPosition}
            labelDistanceFactor={height * 2.8}
          />
          )
        ))}
        {exploded && explodedSupports.map(([x, z], index) => (
          <mesh key={`exploded-support-${index}`} geometry={EXPLODED_SUPPORT_GEOMETRY} material={EXPLODED_SUPPORT_MATERIAL}
            position={[x, (height + getExplodedRoofOffset(floorCount, floorHeight, floorGapRatio)) / 2, -z]} scale={[1, height + getExplodedRoofOffset(floorCount, floorHeight, floorGapRatio), 1]} castShadow receiveShadow />
        ))}
        {(exploded || (viewMode === "building" && showFloorGeometry)) && (
          <group ref={explodedRoofRef} userData={{ exportToGLB: true, explodedRoof: true }}>
            <mesh geometry={generatedGeom.roofGeometry} material={roofMat} castShadow receiveShadow />
          </group>
        )}
        </>
      ) : isFarLod ? (
        <mesh
          geometry={generatedGeom.fallbackSilhouetteGeometry}
          material={primarySectionMat}
          castShadow
          receiveShadow
          onPointerOver={(event) => {
            setHovered(true);
            event.stopPropagation();
          }}
          onPointerMove={(event) => {
            setHoverPos(event.point.clone());
            event.stopPropagation();
          }}
          onPointerOut={(event) => {
            setHovered(false);
            event.stopPropagation();
          }}
          onClick={(event) => {
            event.stopPropagation();
            onSelect(isSelected ? null : buildingId);
          }}
        />
      ) : (
        <group
          onPointerOver={(event) => {
            setHovered(true);
            event.stopPropagation();
          }}
          onPointerMove={(event) => {
            setHoverPos(event.point.clone());
            event.stopPropagation();
          }}
          onPointerOut={(event) => {
            setHovered(false);
            event.stopPropagation();
          }}
          onClick={(event) => {
            event.stopPropagation();
            onSelect(isSelected ? null : buildingId);
          }}
        >
          <mesh
            geometry={generatedGeom.plinthGeometry}
            material={transparentShell ? transparentMaterial(plinthMat) : plinthMat}
            castShadow
            receiveShadow
          />
          {generatedGeom.sections.map((sec, idx) => (
            <mesh
              key={`sec-${idx}`}
              geometry={sec.geometry}
              material={transparentShell ? transparentMaterial(getSurfaceMaterial(sec.materialKind, sec.color, isHighlighted)) : getSurfaceMaterial(sec.materialKind, sec.color, isHighlighted)}
              castShadow
              receiveShadow
            />
          ))}
          {generatedGeom.revealGeometries.map((revGeom, idx) => (
            <mesh
              key={`rev-${idx}`}
              geometry={revGeom}
              material={revealMat}
              castShadow
              receiveShadow
            />
          ))}
          <mesh
            geometry={generatedGeom.roofGeometry}
            material={transparentShell ? transparentMaterial(roofMat) : roofMat}
            castShadow
            receiveShadow
          />
        </group>
      )}
        {hovered && !isSelected && hoverPos && (
          <Html
            position={[hoverPos.x, height + 0.5, hoverPos.z]}
            center
            style={{ pointerEvents: "none" }}
          >
            <div
              style={{
                padding: "6px 9px",
                color: "#f8fafc",
                background: "#101b2b",
                border: "1px solid #334155",
                borderRadius: "6px",
                font: "600 12px system-ui, sans-serif",
                whiteSpace: "nowrap",
              }}
            >
              <div>{tags.name || "Building"}</div>
              <div style={{ fontSize: "10px", fontWeight: 500, color: "#93c5fd", marginTop: "2px" }}>
                {blueprint.styleLabel}
              </div>
            </div>
          </Html>
        )}
        {isSelected && inspectorOpen && !selectedRoom && (
          <Html fullscreen style={{ pointerEvents: "none" }}>
            <div
              role="dialog"
              aria-label={tags.name || "Building Information"}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => event.stopPropagation()}
              className="building-inspector-panel"
              style={{
                pointerEvents: "auto",
                color: "#182334",
                backgroundColor: "rgba(241, 245, 249, 0.88)",
                border: "1px solid rgba(255, 255, 255, 0.72)",
                padding: "18px",
                borderRadius: "12px",
                fontFamily: "system-ui, -apple-system, sans-serif",
                fontSize: "13px",
                boxSizing: "border-box",
                boxShadow: "0 16px 42px rgba(2, 8, 23, 0.28)",
                backdropFilter: "blur(18px)",
                WebkitBackdropFilter: "blur(18px)",
                display: "flex",
                flexDirection: "column",
                gap: "9px",
                height: "min(700px, calc(100vh - 134px))",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: "10px",
                  paddingBottom: "12px",
                  borderBottom: "1px solid #dbe2ea",
                }}
              >
                <div>
                  <div style={{ color: "#64748b", fontSize: "10px", fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase" }}>
                    Building inspector
                  </div>
                  <div style={{ marginTop: "4px", color: "#0f172a", fontWeight: 700, fontSize: "18px", lineHeight: 1.25 }}>
                    {externalBuildingInfo?.name || tags.name || "Unnamed building"}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Collapse building inspector"
                  onClick={() => onInspectorOpenChange(false)}
                  style={{
                    flex: "0 0 auto",
                    border: "1px solid #cbd5e1",
                    borderRadius: "6px",
                    color: "#334155",
                    background: "#ffffff",
                    padding: "6px 9px",
                    cursor: "pointer",
                  }}
                >
                  Hide
                </button>
              </div>
              <div role="tablist" aria-label="Building inspector sections" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "5px", padding: "5px", borderRadius: "9px", background: "#e8edf3" }}>
                {(["information", "controls"] as const).map((tab) => (
                  <button
                    key={tab}
                    id={`building-inspector-tab-${tab}`}
                    type="button"
                    role="tab"
                    aria-selected={inspectorTab === tab}
                    aria-controls="building-inspector-tabpanel"
                    onClick={() => {
                      setInspectorTab(tab);
                      if (tab === "controls") setExplorationActive(true);
                    }}
                    style={{ border: inspectorTab === tab ? "1px solid #cbd5e1" : "1px solid transparent", borderRadius: "7px", padding: "9px 8px", color: inspectorTab === tab ? "#0f172a" : "#64748b", background: inspectorTab === tab ? "#ffffff" : "transparent", boxShadow: inspectorTab === tab ? "0 1px 3px rgba(15,23,42,.1)" : "none", fontSize: "12px", fontWeight: 700, cursor: "pointer" }}
                  >
                    {tab === "information" ? "Description & Information" : "Interactive Controls"}
                  </button>
                ))}
              </div>
              <div
                ref={inspectorTabPanelRef}
                id="building-inspector-tabpanel"
                role="tabpanel"
                aria-labelledby={`building-inspector-tab-${inspectorTab}`}
                onScroll={(event) => {
                  const scrollTop = event.currentTarget.scrollTop;
                  setInspectorScrollPositions((positions) => ({ ...positions, [inspectorTab]: scrollTop }));
                }}
                style={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto", overflowX: "hidden", overscrollBehavior: "contain", paddingRight: "3px" }}
              >
              {inspectorTab === "information" && <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <section
                className="inspector-glass-card"
                aria-label="Architectural identity"
                style={{
                  padding: "9px 10px",
                  borderRadius: "8px",
                  background: "#eef4fa",
                  border: "1px solid #dbe5f0",
                  fontSize: "11.5px",
                  color: "#334155",
                  lineHeight: 1.5,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                  <span style={{ fontWeight: 700, color: "#0f172a" }}>Architectural identity</span>
                  <span
                    style={{
                      fontSize: "9px",
                      fontWeight: 700,
                      padding: "2px 6px",
                      borderRadius: "999px",
                      background: blueprint.styleSource === "osm_tags" ? "#dcfce7" : "#fef3c7",
                      color: blueprint.styleSource === "osm_tags" ? "#166534" : "#92400e",
                      textTransform: "uppercase",
                    }}
                  >
                    {blueprint.styleSource === "osm_tags" ? "OSM-guided" : "Simulated"}
                  </span>
                </div>
                <div>Style: <strong>{blueprint.styleLabel}</strong></div>
                <div>Palette: {blueprint.palette.name}</div>
                <div style={{ textTransform: "capitalize" }}>
                  Roof: {blueprint.roof.roofType.replace(/_/g, " ")} · Facade: {blueprint.facade.windowPattern.replace(/_/g, " ")}
                </div>
              </section>
              <section
                className="inspector-glass-card"
                aria-label="Building information"
                aria-live="polite"
                style={{
                  padding: "9px 10px",
                  borderRadius: "8px",
                  background: "#ffffff",
                  border: "1px solid #dbe2ea",
                  color: "#334155",
                  fontSize: "11.5px",
                  lineHeight: 1.55,
                }}
              >
                <div style={{ fontWeight: 700, color: "#0f172a", marginBottom: "4px" }}>Building information</div>
                <div>Name: {externalBuildingInfo?.name || tags.name || "Unavailable"}</div>
                <div>Address: {externalBuildingInfo?.address || formatOsmAddress(tags) || "Unavailable"}</div>
                <div>Building type: {externalBuildingInfo?.buildingType || tags.building || "Unavailable"}</div>
                <div>Usage: {tags["building:use"] || tags.amenity || tags.shop || tags.office || "Unavailable"}</div>
                <div>Height: {externalBuildingInfo?.heightMeters !== undefined ? formatMeters(externalBuildingInfo.heightMeters) : `${formatMeters(height)}${heightIsEstimated ? " (estimated)" : " (OSM)"}`}</div>
                <div>Floors: {externalBuildingInfo?.floorCount !== undefined ? externalBuildingInfo.floorCount : reportedFloorCount ?? `${floorCount} (estimated)`}</div>
                <div>Description: {externalBuildingInfo?.description || tags.description || "Unavailable"}</div>
                <div>Information source: {externalBuildingInfo?.source || (externalBuildingInfo ? "External building information provider" : "OpenStreetMap tags; external provider data unavailable")}</div>
                {externalBuildingInfo?.externalUrl && (
                  <div><a href={externalBuildingInfo.externalUrl} target="_blank" rel="noreferrer" style={{ color: "#0369a1" }}>Open external building information</a></div>
                )}
                <div style={{ color: buildingInfoStatus === "error" ? "#b91c1c" : "#64748b", marginTop: "3px" }}>
                  {buildingInfoStatus === "loading" ? "Loading external information…" : buildingInfoMessage}
                </div>
                {buildingInfoStatus === "error" && (
                  <button type="button" onClick={() => setBuildingInfoRetry((value) => value + 1)} style={{ marginTop: "4px", padding: "4px 7px", border: "1px solid #94a3b8", borderRadius: "4px", color: "#334155", background: "#fff", cursor: "pointer" }}>Retry external lookup</button>
                )}
                <div style={{ color: "#94a3b8", fontSize: "10px" }}>OSM ID: {osmType}/{osmId} · {latitude.toFixed(5)}, {longitude.toFixed(5)}</div>
                <div>OpenStreetMap: <a href={`https://www.openstreetmap.org/${osmType}/${osmId}`} target="_blank" rel="noreferrer" style={{ color: "#0369a1" }}>View mapped building</a></div>
              </section>
              </div>}
              {inspectorTab === "controls" && <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {isSelected && (
              <section
                className="inspector-glass-card"
                aria-label="Exploded floor controls"
                style={{
                  margin: "10px 0 8px",
                  borderTop: "1px solid rgba(0, 0, 0, 0.1)",
                  paddingTop: "9px",
                }}
              >
                <div style={{ fontWeight: 700, color: "#111827", marginBottom: "6px" }}>
                Floor analysis
                </div>
                <div style={{ color: "#475569", fontSize: "12px", lineHeight: 1.5 }}>
                  <div>
                    {floorCountIsEstimated
                      ? `Estimated: ${floorCount} floor sections`
                      : `Reported: ${reportedFloorCount} levels · ${floorCount} floor sections`}
                    {reportedFloorCount !== null && reportedFloorCount > MAX_BUILDING_FLOORS
                      ? ` (display capped at ${MAX_BUILDING_FLOORS})`
                      : ""}
                  </div>
                  <div>
                    Height: {formatMeters(height)} ({heightIsEstimated ? "estimated" : "OSM"})
                  </div>
                  <div>Average section: {formatMeters(floorHeight)} (derived)</div>
                </div>
                <div
                  style={{
                    marginTop: "6px",
                    color: "#64748b",
                    fontSize: "11px",
                    lineHeight: 1.4,
                  }}
                >
                  Illustrative floor sections only; not architectural plans.
                </div>
                <div
                  aria-live="polite"
                  style={{
                    marginTop: "9px",
                    padding: "8px",
                    borderRadius: "6px",
                    background: "#eef4fa",
                    color: "#334155",
                    fontSize: "11px",
                    lineHeight: 1.45,
                  }}
                >
                  {indoorDataStatus === "loading" && "Loading mapped indoor data from OpenStreetMap..."}
                  {indoorDataStatus === "error" && (
                    <>
                      <div>{indoorDataError || "Indoor map data could not be loaded."}</div>
                      <button
                        type="button"
                        onClick={onIndoorDataRetry}
                        style={{
                          marginTop: "6px",
                          border: "1px solid #94a3b8",
                          borderRadius: "4px",
                          padding: "4px 8px",
                          background: "#ffffff",
                          color: "#1e293b",
                          cursor: "pointer",
                        }}
                      >
                        Retry map data
                      </button>
                    </>
                  )}
                  {indoorDataStatus === "loaded" && mappedFeatureCount > 0 && (
                    <>
                      <div>
                        {mappedFeatureCount} mapped interior feature{mappedFeatureCount === 1 ? "" : "s"} · OpenStreetMap
                      </div>
                      <div>Mapped features come from OSM; generated wall and furniture details are simulations, not surveyed plans.</div>
                      <div>Unlevelled features are shown on the ground floor; mapped level tags determine other floors.</div>
                      {!hasMappedWalls && <div style={{ color: "#92400e" }}>No mapped wall geometry is available; walkthrough walls are simulated.</div>}
                      <button
                        type="button"
                        aria-pressed={showIndoorData}
                        onClick={() => {
                          const next = !showIndoorData;
                          setShowIndoorData(next);
                          setShowProceduralInterior(false);
                          if (next) {
                            setShowFloorGeometry(true);
                            setExplorationActive(true);
                            setViewMode("exploded");
                          }
                        }}
                        style={{
                          width: "100%",
                          marginTop: "7px",
                          border: "1px solid #0284c7",
                          borderRadius: "5px",
                          padding: "6px",
                          color: showIndoorData ? "#ffffff" : "#075985",
                          background: showIndoorData ? "#0284c7" : "#ffffff",
                          cursor: "pointer",
                        }}
                      >
                        {showIndoorData ? "Hide mapped interiors" : "Explode & show mapped interiors"}
                      </button>
                    </>
                  )}
                  {indoorDataStatus === "loaded" && mappedFeatureCount === 0 && (
                    <>
                      <div>No mapped room, corridor, wall, door, or entrance data found for this building.</div>
                      <div>Procedural partitions are illustrative only and are not real floor plans.</div>
                      <button
                        type="button"
                        aria-pressed={showProceduralInterior}
                        onClick={() => {
                          const next = !showProceduralInterior;
                          setShowProceduralInterior(next);
                          setShowIndoorData(false);
                          if (next) {
                            setShowFloorGeometry(true);
                            setExplorationActive(true);
                            setViewMode("exploded");
                          }
                        }}
                        style={{
                          width: "100%",
                          marginTop: "7px",
                          border: "1px solid #d97706",
                          borderRadius: "5px",
                          padding: "6px",
                          color: showProceduralInterior ? "#ffffff" : "#92400e",
                          background: showProceduralInterior ? "#d97706" : "#ffffff",
                          cursor: "pointer",
                        }}
                      >
                        {showProceduralInterior
                          ? "Hide procedural interior"
                          : "Show procedural interior · illustrative"}
                      </button>
                    </>
                  )}
                  {indoorDataStatus === "idle" && "Generate a map to check for available indoor data."}
                </div>
                {!explorationActive ? (
                  <button
                    type="button"
                    onClick={() => {
                      setExplorationActive(true);
                      setShowFloorGeometry(true);
                      setViewMode("floor");
                      setSelectedFloor(0);
                      onWalkthroughFloorChange(0);
                      if (mappedFeatureCount > 0) setShowIndoorData(true);
                    }}
                    style={{
                      width: "100%",
                      marginTop: "9px",
                      padding: "8px 10px",
                      border: "0",
                      borderRadius: "6px",
                      color: "#ffffff",
                      background: "#1268d3",
                      font: "600 13px system-ui, sans-serif",
                      cursor: "pointer",
                    }}
                  >
                    Enter exploration mode
                  </button>
                ) : (
                  <>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "4px", marginTop: "9px" }}>
                      {([
                        ["building", "Full building"],
                        ["exploded", "Exploded view"],
                        ["floor", "Isolate floor"],
                        ["highlight", "Floor highlight"],
                        ["transparent", "Transparent"],
                        ["cutaway", "Cutaway"],
                      ] as const).map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          aria-pressed={viewMode === mode}
                          onClick={() => {
                            setViewMode(mode);
                            setShowFloorGeometry(mode === "building" || ["floor", "exploded", "highlight", "cutaway"].includes(mode));
                            if (mode === "building") {
                              setShowIndoorData(false);
                              setShowProceduralInterior(false);
                            }
                            if (["exploded", "highlight", "cutaway"].includes(mode) && selectedFloor === null) setSelectedFloor(0);
                            if (mode === "cutaway" || mode === "exploded" || mode === "transparent") {
                              setShowIndoorData(hasMappedWalls);
                              setShowProceduralInterior(!hasMappedWalls);
                            }
                            if (mode === "exploded" && selectedFloor === null) {
                              setSelectedFloor(0);
                            }
                          }}
                          style={{
                            flex: 1,
                            border: viewMode === mode ? "1px solid #0284c7" : "1px solid #cbd5e1",
                            borderRadius: "5px",
                            padding: "6px 3px",
                            color: viewMode === mode ? "#ffffff" : "#1e293b",
                            background: viewMode === mode ? "#0284c7" : "#ffffff",
                            fontSize: "10px",
                            cursor: "pointer",
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: "flex", gap: "4px", marginTop: "5px" }}>
                      {(["orbit", "topdown", "walkthrough"] as const).map((view) => (
                        <button
                          key={view}
                          type="button"
                          aria-pressed={cameraView === view}
                          onClick={() => {
                            if (view === "walkthrough") {
                              setExplorationActive(true);
                              setShowFloorGeometry(true);
                              setShowIndoorData(mappedFeatureCount > 0);
                              setShowProceduralInterior(!hasMappedWalls);
                              if (viewMode === "building") setViewMode("floor");
                              if (selectedFloor === null) {
                                setSelectedFloor(0);
                                onWalkthroughFloorChange(0);
                              } else {
                                onWalkthroughFloorChange(selectedFloor);
                              }
                            }
                            onCameraViewChange(view);
                          }}
                          style={{
                            flex: 1,
                            border: cameraView === view ? "1px solid #0284c7" : "1px solid #cbd5e1",
                            borderRadius: "5px",
                            padding: "6px 3px",
                            color: cameraView === view ? "#ffffff" : "#1e293b",
                            background: cameraView === view ? "#0284c7" : "#ffffff",
                            fontSize: "10px",
                            cursor: "pointer",
                          }}
                        >
                          {view === "topdown" ? "Top-down" : view === "walkthrough" ? "Walkthrough" : "Orbit"}
                        </button>
                      ))}
                    </div>
                    {cameraView === "walkthrough" && (
                      <div
                        style={{
                          marginTop: "5px",
                          borderRadius: "5px",
                          background: "#0f172a",
                          color: "#e2e8f0",
                          padding: "7px",
                          fontSize: "10px",
                        }}
                      >
                        Click the 3D view · WASD move · Shift sprint · Space jump · Mouse/touch look · Esc exits
                      </div>
                    )}
                    {cameraView === "walkthrough" && (
                      <div style={{ display: "flex", gap: 5, marginTop: 5 }}>
                      <button type="button" onClick={() => {
                        const target = document.querySelector(".mapforge-scene");
                        if (!document.fullscreenElement) void target?.requestFullscreen?.();
                        else void document.exitFullscreen();
                      }} style={{
                          flex: 1,
                          border: "1px solid #94a3b8",
                          borderRadius: "5px",
                          padding: "6px",
                          color: "#1e293b",
                          background: "#fff",
                          cursor: "pointer",
                        }}>
                        Fullscreen
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onCameraViewChange("orbit");
                          setExplorationActive(false);
                          setViewMode("building");
                          setShowFloorGeometry(false);
                        }}
                        style={{
                          flex: 1,
                          width: "100%",
                          marginTop: "5px",
                          border: "1px solid #b91c1c",
                          borderRadius: "5px",
                          padding: "6px",
                          color: "#991b1b",
                          background: "#fff",
                          cursor: "pointer",
                        }}
                      >
                        Exit walkthrough
                      </button>
                      </div>
                    )}
                    <div style={{ marginTop: "8px", color: "#475569", fontSize: "11px" }}>
                      Floors · mapped rooms
                    </div>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
                        gap: "4px",
                        maxHeight: "112px",
                        overflowY: "auto",
                      }}
                    >
                      {floorLevels.map((level) => (
                        <button
                          key={level}
                          type="button"
                          aria-pressed={selectedFloor === level}
                          onClick={() => {
                            setSelectedFloor(level);
                            onWalkthroughFloorChange(level);
                            setViewMode("floor");
                            setShowFloorGeometry(true);
                          }}
                          style={{
                            padding: "5px 2px",
                            border: selectedFloor === level ? "1px solid #0284c7" : "1px solid #cbd5e1",
                            borderRadius: "4px",
                            color: selectedFloor === level ? "#ffffff" : "#1e293b",
                            background: selectedFloor === level ? "#0284c7" : "#ffffff",
                            font: "500 10px system-ui, sans-serif",
                            cursor: "pointer",
                          }}
                        >
                          {floorLabel(level)} · {roomCount(level)}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                {exploded && (
                  <label
                    style={{
                      display: "block",
                      marginTop: "9px",
                      color: "#475569",
                      fontSize: "11px",
                    }}
                  >
                    Floor separation: {Math.round(floorGapRatio * 100)}% of original floor height
                    <input
                      aria-label="Floor separation"
                      type="range"
                      min={FLOOR_SEPARATION_MIN}
                      max={FLOOR_SEPARATION_MAX}
                      step="0.05"
                      value={floorGapRatio}
                      onChange={(event) => setFloorGapRatio(Number(event.target.value))}
                      style={{ width: "100%", display: "block", accentColor: "#0284c7" }}
                    />
                  </label>
                )}
                {exploded && (
                  <div style={{ marginTop: "9px" }}>
                    <div style={{ color: "#475569", fontSize: "12px", marginBottom: "5px" }}>
                      Highlight a floor
                    </div>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
                        gap: "4px",
                        maxHeight: "112px",
                        overflowY: "auto",
                      }}
                    >
                      {Array.from({ length: floorCount }, (_, floorIndex) => (
                        <button
                          key={floorIndex}
                          type="button"
                          aria-pressed={selectedFloor === floorIndex}
                          onClick={() =>
                            setSelectedFloor((current) =>
                              current === floorIndex ? null : floorIndex
                            )
                          }
                          style={{
                            padding: "5px 2px",
                            border: selectedFloor === floorIndex
                              ? "1px solid #0284c7"
                              : "1px solid #cbd5e1",
                            borderRadius: "4px",
                            color: selectedFloor === floorIndex ? "#ffffff" : "#1e293b",
                            background: selectedFloor === floorIndex ? "#0284c7" : "#ffffff",
                            font: "500 10px system-ui, sans-serif",
                            cursor: "pointer",
                          }}
                        >
                          {floorIndex + 1}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => { setExportType("glb"); setAction(true); }}
                  style={{ width: "100%", marginTop: "10px", padding: "9px 10px", border: "1px solid #0f766e", borderRadius: "6px", color: "#ffffff", background: "#0f766e", fontSize: "12px", fontWeight: 700, cursor: "pointer" }}
                >
                  Export current view as GLB
                </button>
              </section>
            )}
              </div>}
              {inspectorTab === "information" && <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {["building", "height", "building:levels", "amenity", "denomination"].map(
              (key) =>
                tags[key] &&
                (key !== "building" || tags[key] !== "yes") && (
                  <div
                    key={key}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      margin: "4px 0",
                    }}
                  >
                    <span style={{ fontWeight: "500", color: "#5f6368" }}>
                      {key === "building"
                        ? "Type"
                        : key === "height"
                        ? "Height"
                        : key === "building:levels"
                        ? "Levels"
                        : key === "amenity"
                        ? "Facility"
                        : key === "denomination"
                        ? "Denomination"
                        : key.replace(/_/g, " ")}
                      :
                    </span>
                    <span style={{ textTransform: "capitalize" }}>
                      {key === "height"
                        ? `${tags[key]}${/(?:m|meters?|ft|feet|')\s*$/i.test(String(tags[key]).trim()) ? "" : " m"}`
                        : tags[key]}
                    </span>
                  </div>
                )
            )}
            {[
              "addr:street",
              "addr:housenumber",
              "addr:district",
              "addr:city",
              "addr:postcode",
            ].some((key) => tags[key]) && (
              <div
                style={{
                  margin: "10px 0 8px",
                  borderTop: "1px solid rgba(0, 0, 0, 0.08)",
                  paddingTop: "8px",
                }}
              >
                <div style={{ fontWeight: "500", marginBottom: "4px", color: "#5f6368" }}>
                  Address
                </div>
                <div style={{ marginLeft: "4px", fontSize: "12px", color: "#5f6368" }}>
                  {[
                    [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" "),
                    tags["addr:district"],
                    tags["addr:city"],
                    tags["addr:postcode"],
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </div>
              </div>
            )}
            {Object.entries(tags).filter(
              ([key]) =>
                ![
                  "building",
                  "name",
                  "height",
                  "building:levels",
                  "source",
                  "amenity",
                  "denomination",
                ].includes(key) &&
                !key.startsWith("addr:") &&
                !key.startsWith("name:") &&
                !key.startsWith("alt_name:")
            ).length > 0 && (
              <div
                style={{
                  margin: "10px 0 4px",
                  borderTop: "1px solid rgba(0, 0, 0, 0.08)",
                  paddingTop: "8px",
                }}
              >
                <div
                  style={{
                    fontWeight: "500",
                    marginBottom: "4px",
                    color: "#5f6368",
                    cursor: "pointer",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                  onClick={() => setShowAdditionalInfo(!showAdditionalInfo)}
                >
                  Additional Information
                  <span>{showAdditionalInfo ? "▲" : "▼"}</span>
                </div>
                {showAdditionalInfo && (
                  <div>
                    {Object.entries(tags)
                      .filter(
                        ([key]) =>
                          ![
                            "building",
                            "name",
                            "height",
                            "building:levels",
                            "source",
                            "amenity",
                            "denomination",
                          ].includes(key) &&
                          !key.startsWith("addr:") &&
                          !key.startsWith("name:") &&
                          !key.startsWith("alt_name:")
                      )
                      .map(([key, value]) => {
                        if (
                          key === "description" ||
                          (typeof value === "string" && value.length > 80)
                        ) {
                          return (
                            <div key={key} style={{ margin: "8px 0" }}>
                              <div
                                style={{ fontWeight: "500", color: "#5f6368", marginBottom: "4px" }}
                              >
                                {key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, " ")}
                              </div>
                              <div
                                style={{
                                  textAlign: "left",
                                  fontSize: "12px",
                                  color: "#5f6368",
                                  fontWeight: "400",
                                  textWrap: "wrap",
                                  whiteSpace: "pre-wrap",
                                  lineHeight: "1.4",
                                  backgroundColor: "rgba(0,0,0,0.02)",
                                  padding: "6px 8px",
                                  borderRadius: "4px",
                                }}
                              >
                                {String(value)}
                              </div>
                            </div>
                          );
                        }
                        return (
                          <div
                            key={key}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              margin: "4px 0",
                            }}
                          >
                            <span
                              style={{
                                fontWeight: "700",
                                color: "#5f6368",
                                textAlign: "left",
                              }}
                            >
                              {key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, " ")}:
                            </span>
                            <span
                              style={{
                                textTransform: "capitalize",
                                fontWeight: "400",
                                textAlign: "right",
                              }}
                            >
                              {String(value)}
                            </span>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            )}
            {Object.entries(tags).filter(([key]) => key.startsWith("name:")).length > 0 && (
              <div
                style={{
                  margin: "10px 0 4px",
                  borderTop: "1px solid rgba(0, 0, 0, 0.08)",
                  paddingTop: "8px",
                  textAlign: "right",
                }}
              >
                <div
                  style={{
                    fontWeight: "500",
                    marginBottom: "4px",
                    color: "#5f6368",
                    cursor: "pointer",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                  onClick={() => setShowTranslations(!showTranslations)}
                >
                  Name Translations
                  <span>{showTranslations ? "▲" : "▼"}</span>
                </div>
                {showTranslations && (
                  <div>
                    {Object.entries(tags)
                      .filter(([key]) => key.startsWith("name:"))
                      .map(([key, value]) => (
                        <div
                          key={key}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            margin: "4px 0",
                          }}
                        >
                          <span style={{ fontWeight: "500", color: "#5f6368" }}>
                            {key.replace("name:", "").toUpperCase()}:
                          </span>
                          <span style={{ textTransform: "capitalize" }}>{String(value)}</span>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}
              </div>}
              </div>
          </div>
        </Html>
      )}
    </group>
  );
}

// Highway types rendered as pedestrian paths (lighter material, narrower).
const PEDESTRIAN_TYPES = new Set([
  "footway", "path", "steps", "pedestrian", "track", "cycleway",
]);

// Half-widths in scene units (1 unit ≈ 2 m at mid-latitudes).
// Keyed by OSM highway tag value.
const ROAD_HALF_WIDTH: Record<string, number> = {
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
  // Pedestrian / non-vehicle — narrow
  pedestrian: 0.5,
  footway: 0.4,
  cycleway: 0.4,
  path: 0.35,
  track: 0.45,
  steps: 0.3,
};
const DEFAULT_ROAD_HALF_WIDTH = 1.5;

// Build a flat ribbon THREE.Shape from a projected 2-D polyline.
// Returns null if the polyline is degenerate.
function buildRoadShape(pts: THREE.Vector2[], halfW: number): THREE.Shape | null {
  const left: THREE.Vector2[] = [];
  const right: THREE.Vector2[] = [];

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    // Perpendicular unit vector (90° CCW)
    const nx = (-dy / len) * halfW;
    const ny = (dx / len) * halfW;

    if (left.length === 0) {
      left.push(new THREE.Vector2(a.x + nx, a.y + ny));
      right.push(new THREE.Vector2(a.x - nx, a.y - ny));
    }
    left.push(new THREE.Vector2(b.x + nx, b.y + ny));
    right.push(new THREE.Vector2(b.x - nx, b.y - ny));
  }

  if (left.length < 2) return null;

  const shape = new THREE.Shape();
  shape.moveTo(left[0].x, left[0].y);
  for (let i = 1; i < left.length; i++) shape.lineTo(left[i].x, left[i].y);
  for (let i = right.length - 1; i >= 0; i--) shape.lineTo(right[i].x, right[i].y);
  shape.closePath();
  return shape;
}

const ROAD_EXTRUDE = { steps: 1, depth: 0.1, bevelEnabled: false } as const;

// ── Polygon ring → THREE.Shape ─────────────────────────────────────────────

import type { PolygonRing, PolylineElem } from "@/state/areaStore";

type BBox = { minLat: number; maxLat: number; minLng: number; maxLng: number };

/**
 * Sutherland-Hodgman polygon clip against an axis-aligned lat/lon bbox.
 * Clips the ring against each of the 4 half-planes in turn.
 * Returns null if the clipped result has fewer than 3 vertices.
 */
function clipPolygonRingToBbox(
  ring: Array<{ lat: number; lon: number }>,
  minLat: number, maxLat: number,
  minLng: number, maxLng: number
): Array<{ lat: number; lon: number }> | null {
  const lerp = (
    a: { lat: number; lon: number },
    b: { lat: number; lon: number },
    t: number
  ) => ({ lat: a.lat + t * (b.lat - a.lat), lon: a.lon + t * (b.lon - a.lon) });

  type Plane = {
    inside: (p: { lat: number; lon: number }) => boolean;
    intersect: (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => { lat: number; lon: number };
  };

  const planes: Plane[] = [
    // left: lon >= minLng
    { inside: (p) => p.lon >= minLng, intersect: (a, b) => lerp(a, b, (minLng - a.lon) / (b.lon - a.lon)) },
    // right: lon <= maxLng
    { inside: (p) => p.lon <= maxLng, intersect: (a, b) => lerp(a, b, (maxLng - a.lon) / (b.lon - a.lon)) },
    // bottom: lat >= minLat
    { inside: (p) => p.lat >= minLat, intersect: (a, b) => lerp(a, b, (minLat - a.lat) / (b.lat - a.lat)) },
    // top: lat <= maxLat
    { inside: (p) => p.lat <= maxLat, intersect: (a, b) => lerp(a, b, (maxLat - a.lat) / (b.lat - a.lat)) },
  ];

  // Remove closing duplicate point if present before processing.
  let poly = ring.slice();
  if (poly.length > 1) {
    const first = poly[0];
    const last = poly[poly.length - 1];
    if (Math.abs(first.lat - last.lat) < 1e-10 && Math.abs(first.lon - last.lon) < 1e-10) {
      poly = poly.slice(0, -1);
    }
  }

  for (const plane of planes) {
    if (poly.length === 0) return null;
    const input = poly;
    poly = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[i];
      const b = input[(i + 1) % input.length];
      const aIn = plane.inside(a);
      const bIn = plane.inside(b);
      if (aIn) {
        poly.push(a);
        if (!bIn) poly.push(plane.intersect(a, b));
      } else if (bIn) {
        poly.push(plane.intersect(a, b));
      }
    }
  }

  return poly.length >= 3 ? poly : null;
}

/**
 * Signed area of a 2-D polygon using the shoelace formula.
 * Result > 0 → counter-clockwise (CCW).
 * Result < 0 → clockwise (CW).
 * The array must NOT contain a closing duplicate — wrap-around is handled via modulo.
 */
function signedArea2D(pts: THREE.Vector2[]): number {
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

/**
 * Projects a polygon ring into a THREE.Shape, applying bbox clipping and
 * winding-order correction as needed.
 *
 * Strategy (AABB-based, no arbitrary thresholds):
 *  1. Compute the ring's AABB in lat/lon space.
 *  2. AABB doesn't intersect scene bbox → skip (completely outside).
 *  3. AABB fully inside scene bbox → project as-is (no clipping needed).
 *  4. AABB partially overlaps → clip with Sutherland-Hodgman, then project.
 *
 * After projection, the winding order is normalised to CCW using the shoelace
 * formula. THREE.ShapeGeometry requires CCW outer rings; a CW ring is treated
 * as a hole and triangulates to just edge slivers.
 *
 * Returns null to indicate "skip this ring".
 */
function buildPolygonShapeClipped(
  ring: PolygonRing["ring"],
  refLat: number,
  refLng: number,
  scaleX: number,
  scaleY: number,
  bbox: BBox
): THREE.Shape | null {
  if (ring.length < 3) return null;

  const { minLat, maxLat, minLng, maxLng } = bbox;

  // Compute the ring's AABB in lat/lon space.
  let rMinLat = Infinity, rMaxLat = -Infinity;
  let rMinLng = Infinity, rMaxLng = -Infinity;
  for (const pt of ring) {
    if (pt.lat < rMinLat) rMinLat = pt.lat;
    if (pt.lat > rMaxLat) rMaxLat = pt.lat;
    if (pt.lon < rMinLng) rMinLng = pt.lon;
    if (pt.lon > rMaxLng) rMaxLng = pt.lon;
  }

  // 2. No overlap at all → skip.
  const aabbOverlaps =
    rMaxLng >= minLng && rMinLng <= maxLng &&
    rMaxLat >= minLat && rMinLat <= maxLat;
  if (!aabbOverlaps) return null;

  // 3/4. Fully inside → project as-is; partially outside → clip first.
  const fullyInside =
    rMinLat >= minLat && rMaxLat <= maxLat &&
    rMinLng >= minLng && rMaxLng <= maxLng;

  let workingRing: typeof ring;
  if (fullyInside) {
    workingRing = ring;
  } else {
    const clipped = clipPolygonRingToBbox(ring, minLat, maxLat, minLng, maxLng);
    if (!clipped || clipped.length < 3) return null;
    workingRing = clipped;
  }

  // Project to scene coordinates.
  const pts = workingRing.map((pt) => new THREE.Vector2(
    (pt.lon - refLng) * scaleX,
    (pt.lat - refLat) * scaleY,
  ));

  // Strip any closing duplicate before the winding check so modulo wrap-around
  // is correct (the shoelace formula must not double-count the closing edge).
  if (pts.length > 1 && pts[0].distanceTo(pts[pts.length - 1]) < 1e-6) {
    pts.pop();
  }
  if (pts.length < 3) return null;

  // Normalise to CCW: THREE.ShapeGeometry triangulates CCW rings as filled
  // faces; a CW outer ring is treated as a hole and produces only edge slivers.
  if (signedArea2D(pts) < 0) pts.reverse();

  // Re-close the path for THREE.Shape.
  pts.push(pts[0].clone());
  return new THREE.Shape(pts);
}

// ── Polyline clipping ─────────────────────────────────────────────────────────

/**
 * Liang-Barsky parametric segment clip against an axis-aligned rectangle.
 * Works in any 2-D coordinate system (lat/lon here).
 * Returns [x0,y0, x1,y1] of the clipped segment, or null if fully outside.
 */
function clipSegment(
  x0: number, y0: number,
  x1: number, y1: number,
  xmin: number, ymin: number,
  xmax: number, ymax: number
): [number, number, number, number] | null {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0;
  const dy = y1 - y0;

  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;        // parallel edge — outside if q < 0
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
    else       { if (r < t0) return false; if (r < t1) t1 = r; }
    return true;
  };

  if (
    !clip(-dx, x0 - xmin) ||
    !clip( dx, xmax - x0) ||
    !clip(-dy, y0 - ymin) ||
    !clip( dy, ymax - y0)
  ) return null;

  return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy];
}

type LatLon = { lat: number; lon: number };

/**
 * Clips a lat/lon polyline to the given bounding box.
 * Returns one or more contiguous sub-polylines (a road crossing a bbox corner
 * may produce two separate segments).
 */
function clipPolylineToBbox(
  pts: LatLon[],
  minLat: number, maxLat: number,
  minLng: number, maxLng: number
): LatLon[][] {
  const result: LatLon[][] = [];
  let current: LatLon[] = [];

  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const seg = clipSegment(
      p0.lon, p0.lat, p1.lon, p1.lat,
      minLng, minLat, maxLng, maxLat
    );
    if (!seg) {
      if (current.length >= 2) result.push(current);
      current = [];
      continue;
    }
    const [x0, y0, x1, y1] = seg;
    const cp0: LatLon = { lat: y0, lon: x0 };
    const cp1: LatLon = { lat: y1, lon: x1 };

    if (current.length === 0) {
      current.push(cp0, cp1);
    } else {
      const last = current[current.length - 1];
      // If the clipped start equals the last accumulated point, extend;
      // otherwise the segment was clipped at entry — start a new chain.
      if (Math.abs(last.lat - cp0.lat) < 1e-10 && Math.abs(last.lon - cp0.lon) < 1e-10) {
        current.push(cp1);
      } else {
        result.push(current);
        current = [cp0, cp1];
      }
    }
  }
  if (current.length >= 2) result.push(current);
  return result;
}

function RoadMesh({
  shape,
  material,
  yPos = 0,
}: {
  shape: THREE.Shape;
  material: THREE.MeshStandardMaterial;
  yPos?: number;
}) {
  const meshRef = useRef<THREE.Mesh>(null!);
  useEffect(() => {
    meshRef.current.userData.exportToGLB = true;
  }, []);

  return (
    <mesh
      ref={meshRef}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, yPos, 0]}
      material={material}
      receiveShadow
    >
      <extrudeGeometry args={[shape, ROAD_EXTRUDE]} />
    </mesh>
  );
}

// ── Bridge support pillar ──────────────────────────────────────────────────

function BridgePillar({ cx, cz }: { cx: number; cz: number }) {
  const meshRef = useRef<THREE.Mesh>(null!);
  useEffect(() => {
    meshRef.current.userData.exportToGLB = true;
  }, []);
  // Pillar spans from y=0 to y=BRIDGE_Y; positioned at centroid of road ribbon.
  return (
    <mesh
      ref={meshRef}
      position={[cx, BRIDGE_Y / 2, cz]}
      material={PILLAR_MAT}
      castShadow
      receiveShadow
    >
      <boxGeometry args={[0.6, BRIDGE_Y, 0.6]} />
    </mesh>
  );
}

// ── Flat polygon mesh (parks, water, forests) ──────────────────────────────

function FlatPolygonMesh({
  shape,
  material,
  yPos,
}: {
  shape: THREE.Shape;
  material: THREE.MeshStandardMaterial;
  yPos: number;
}) {
  const meshRef = useRef<THREE.Mesh>(null!);
  useEffect(() => {
    meshRef.current.userData.exportToGLB = true;
  }, []);
  return (
    <mesh
      ref={meshRef}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, yPos, 0]}
      material={material}
      receiveShadow
    >
      <extrudeGeometry args={[shape, FLAT_EXTRUDE]} />
    </mesh>
  );
}

function RoadMeshes({
  roadMat,
  sidewalkMat,
  pathMat,
}: {
  roadMat: THREE.MeshStandardMaterial;
  sidewalkMat: THREE.MeshStandardMaterial;
  pathMat: THREE.MeshStandardMaterial;
}) {
  const roads = useAreaStore((state) => state.roads);
  const projection = useAreaStore((state) => state.projection);

  const roadItems = useMemo(() => {
    if (!projection) return [];
    const { refLat, refLng, scaleX, scaleY, bbox } = projection;
    return roads.flatMap((road, i) => {
      if (!road.geometry || road.geometry.length < 2) return [];
      const highwayType: string = road.tags?.highway ?? "";
      const halfW = ROAD_HALF_WIDTH[highwayType] ?? DEFAULT_ROAD_HALF_WIDTH;
      const isPedestrian = PEDESTRIAN_TYPES.has(highwayType);
      const material = isPedestrian ? pathMat : roadMat;
      const isBridge = road.tags?.bridge === "yes";
      const yPos = isBridge ? BRIDGE_Y : 0;

      const clippedChains = clipPolylineToBbox(
        road.geometry as LatLon[],
        bbox.minLat, bbox.maxLat, bbox.minLng, bbox.maxLng
      );

      return clippedChains.flatMap((chain, ci) => {
        const pts2d = chain.map((pt) => new THREE.Vector2(
          (pt.lon - refLng) * scaleX,
          (pt.lat - refLat) * scaleY,
        ));
        const shape = buildRoadShape(pts2d, halfW);
        if (!shape) return [];
        const sidewalkShape = !isPedestrian
          ? buildRoadShape(pts2d, halfW + 0.72)
          : null;

        // Pillar centroid: average of 2-D ribbon points.
        // In the mesh's local frame (rotated -90° around X), the scene-space
        // X maps to pts2d.x and scene-space Z maps to -pts2d.y.
        const cx = pts2d.reduce((s, p) => s + p.x, 0) / pts2d.length;
        const cz = -(pts2d.reduce((s, p) => s + p.y, 0) / pts2d.length);

        return [{
          shape,
          sidewalkShape,
          material,
          yPos,
          isBridge,
          cx,
          cz,
          key: `${road.id ?? i}-${ci}`,
        }];
      });
    });
  }, [roads, projection, roadMat, pathMat]);

  return (
    <>
      {roadItems.map(({ shape, sidewalkShape, material, yPos, isBridge, cx, cz, key }) => (
        <group key={key}>
          {sidewalkShape && (
            <RoadMesh shape={sidewalkShape} material={sidewalkMat} yPos={yPos - 0.025} />
          )}
          <RoadMesh shape={shape} material={material} yPos={yPos} />
          {isBridge && <BridgePillar cx={cx} cz={cz} />}
        </group>
      ))}
    </>
  );
}

// ── Parks + grass ──────────────────────────────────────────────────────────

function GreenMeshes({ parkMat }: { parkMat: THREE.MeshStandardMaterial }) {
  const parks = useAreaStore((state) => state.parks);
  const projection = useAreaStore((state) => state.projection);

  const shapes = useMemo(() => {
    if (!projection) return [];
    const { refLat, refLng, scaleX, scaleY, bbox } = projection;
    return parks.flatMap(({ key, ring }) => {
      const shape = buildPolygonShapeClipped(ring, refLat, refLng, scaleX, scaleY, bbox);
      if (!shape) return [];
      return [{ shape, key }];
    });
  }, [parks, projection]);

  return (
    <>
      {shapes.map(({ shape, key }) => (
        <FlatPolygonMesh key={key} shape={shape} material={parkMat} yPos={PARK_Y} />
      ))}
    </>
  );
}

// ── Water polygons ─────────────────────────────────────────────────────────

function WaterPolygonMeshes({ waterMat }: { waterMat: THREE.MeshStandardMaterial }) {
  const waterPolygons = useAreaStore((state) => state.waterPolygons);
  const projection = useAreaStore((state) => state.projection);

  const shapes = useMemo(() => {
    if (!projection) return [];
    const { refLat, refLng, scaleX, scaleY, bbox } = projection;
    return waterPolygons.flatMap(({ key, ring }) => {
      const shape = buildPolygonShapeClipped(ring, refLat, refLng, scaleX, scaleY, bbox);
      if (!shape) return [];
      return [{ shape, key }];
    });
  }, [waterPolygons, projection]);

  return (
    <>
      {shapes.map(({ shape, key }) => (
        <FlatPolygonMesh key={key} shape={shape} material={waterMat} yPos={WATER_POLYGON_Y} />
      ))}
    </>
  );
}

// ── Rivers + streams (ribbon mesh) ────────────────────────────────────────

function WaterRibbonMeshes({ waterMat }: { waterMat: THREE.MeshStandardMaterial }) {
  const rivers = useAreaStore((state) => state.rivers);
  const streams = useAreaStore((state) => state.streams);
  const projection = useAreaStore((state) => state.projection);

  const shapes = useMemo(() => {
    if (!projection) return [];
    const { refLat, refLng, scaleX, scaleY, bbox } = projection;

    const process = (elems: PolylineElem[], halfW: number) =>
      elems.flatMap((el, i) => {
        const clipped = clipPolylineToBbox(
          el.geometry as LatLon[],
          bbox.minLat, bbox.maxLat, bbox.minLng, bbox.maxLng
        );
        return clipped.flatMap((chain, ci) => {
          const pts2d = chain.map((pt) => new THREE.Vector2(
            (pt.lon - refLng) * scaleX,
            (pt.lat - refLat) * scaleY,
          ));
          const shape = buildRoadShape(pts2d, halfW);
          if (!shape) return [];
          return [{ shape, key: `${el.id ?? i}-${ci}` }];
        });
      });

    return [
      ...process(rivers, RIVER_HALF_WIDTH),
      ...process(streams, STREAM_HALF_WIDTH),
    ];
  }, [rivers, streams, projection]);

  return (
    <>
      {shapes.map(({ shape, key }) => (
        <RoadMesh key={key} shape={shape} material={waterMat} yPos={WATER_RIBBON_Y} />
      ))}
    </>
  );
}

// ── Forests ────────────────────────────────────────────────────────────────

function ForestMeshes({ forestMat }: { forestMat: THREE.MeshStandardMaterial }) {
  const forests = useAreaStore((state) => state.forests);
  const projection = useAreaStore((state) => state.projection);

  const shapes = useMemo(() => {
    if (!projection) return [];
    const { refLat, refLng, scaleX, scaleY, bbox } = projection;
    return forests.flatMap(({ key, ring }) => {
      const shape = buildPolygonShapeClipped(ring, refLat, refLng, scaleX, scaleY, bbox);
      if (!shape) return [];
      return [{ shape, key }];
    });
  }, [forests, projection]);

  return (
    <>
      {shapes.map(({ shape, key }) => (
        <FlatPolygonMesh key={key} shape={shape} material={forestMat} yPos={FOREST_Y} />
      ))}
    </>
  );
}

// ── Railways ───────────────────────────────────────────────────────────────

function RailwayMeshes() {
  const railways = useAreaStore((state) => state.railways);
  const projection = useAreaStore((state) => state.projection);

  const shapes = useMemo(() => {
    if (!projection) return [];
    const { refLat, refLng, scaleX, scaleY, bbox } = projection;
    return railways.flatMap((el, i) => {
      const clipped = clipPolylineToBbox(
        el.geometry as LatLon[],
        bbox.minLat, bbox.maxLat, bbox.minLng, bbox.maxLng
      );
      return clipped.flatMap((chain, ci) => {
        const pts2d = chain.map((pt) => new THREE.Vector2(
          (pt.lon - refLng) * scaleX,
          (pt.lat - refLat) * scaleY,
        ));
        const shape = buildRoadShape(pts2d, RAILWAY_HALF_WIDTH);
        if (!shape) return [];
        return [{ shape, key: `rail-${el.id ?? i}-${ci}` }];
      });
    });
  }, [railways, projection]);

  return (
    <>
      {shapes.map(({ shape, key }) => (
        <RoadMesh key={key} shape={shape} material={RAILWAY_MAT} yPos={RAILWAY_Y} />
      ))}
    </>
  );
}

// Stable position — module-level constant so R3F never sees a new array reference.
const GROUND_POSITION: [number, number, number] = [0, -0.25, 0];

// sceneWidth / sceneDepth are computed in Space via useMemo(…, [center]) so they
// only change when the user generates a new scene, never on canvas resize.
function GroundPlane({
  sceneWidth,
  sceneDepth,
  timeOfDay,
}: {
  sceneWidth: number;
  sceneDepth: number;
  timeOfDay: TimeOfDay;
}) {
  const meshRef = useRef<THREE.Mesh>(null!);
  const includeGroundPlane = useActionStore((state) => state.includeGroundPlane);

  const groundMaterial = useMemo(() => {
    const pair = getConcreteTexturePair();
    const map = pair.map.clone();
    const bumpMap = pair.bumpMap.clone();
    const rx = Math.max(1, sceneWidth * 0.14);
    const rz = Math.max(1, sceneDepth * 0.14);
    map.repeat.set(rx, rz);
    bumpMap.repeat.set(rx, rz);
    map.needsUpdate = true;
    bumpMap.needsUpdate = true;
    return {
      material: new THREE.MeshStandardMaterial({
        color: getGroundPreviewColor(timeOfDay),
        map,
        bumpMap,
        bumpScale: 0.02,
        roughness: 0.94,
        metalness: 0.02,
      }),
      map,
      bumpMap,
    };
  }, [timeOfDay, sceneWidth, sceneDepth]);

  useEffect(() => {
    return () => {
      groundMaterial.material.dispose();
      groundMaterial.map.dispose();
      groundMaterial.bumpMap.dispose();
    };
  }, [groundMaterial]);

  // Stable args tuple — only a new array when dimensions actually change.
  const boxArgs = useMemo<[number, number, number]>(
    () => [sceneWidth, 0.5, sceneDepth],
    [sceneWidth, sceneDepth]
  );

  useEffect(() => {
    if (!meshRef.current) return;
    meshRef.current.userData.exportToGLB = true;
    meshRef.current.userData.groundPlane = true;
  }, []);

  if (!includeGroundPlane) return null;

  // Top face sits at y = 0, flush with building bases.
  // X = longitudinal span, Z = latitudinal span (world Z after building rotation).
  return (
    <mesh
      ref={meshRef}
      position={GROUND_POSITION}
      material={groundMaterial.material}
      receiveShadow
    >
      <boxGeometry args={boxArgs} />
    </mesh>
  );
}

export function Export() {
  const { scene } = useThree();
  const action = useActionStore((state) => state.action);
  const fleetSpaceId = useActionStore((state) => state.fleetSpaceId);

  const exportType = useActionStore((state) => state.exportType);

  const setAction = useActionStore((state) => state.setAction);

  useEffect(() => {
    if (action === true) {
      setAction(false);
      exportGLB();
    }
  }, [action, setAction, scene]);

  const uploadFleet = async (blob) => {
    const formData = new FormData();

    formData.append("object", blob, "box3d.glb");
    formData.append("title", "New Object");
    formData.append("description", "");
    formData.append("spaceId", fleetSpaceId);

    await instanceFleet.post("space/file/mesh", formData, {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    });
  };

  const exportGLB = () => {
    const exportRoot = new THREE.Group();
    const cloneExportable = (source: THREE.Object3D): THREE.Object3D | null => {
      if (source.userData?.excludeFromGLB === true) return null;
      if (source instanceof THREE.InstancedMesh && source.count === 0) return null;
      const clone = source.clone(false);
      source.children.forEach((child) => {
        const childClone = cloneExportable(child);
        if (childClone) clone.add(childClone);
      });
      return clone;
    };
    scene.traverse((child) => {
      if (child.userData?.exportToGLB === true) {
        let parent = child.parent;
        while (parent && parent !== scene) {
          if (parent.userData?.exportToGLB === true) return;
          parent = parent.parent;
        }
        const clone = cloneExportable(child);
        if (!clone) return;
        // Swap preview material → opaque export material on the ground plane
        if (child.userData?.groundPlane === true && clone instanceof THREE.Mesh) {
          clone.material = GROUND_MAT;
        }
        exportRoot.add(clone);
      }
    });
    const exporter = new GLTFExporter();
    const options = { binary: true, embedImages: true };
    exporter.parse(
      exportRoot,
      (result) => {
        if (result instanceof ArrayBuffer) {
          const blob = new Blob([result], { type: "model/gltf-binary" });

          if (exportType == "glb") {
            const link = document.createElement("a");
            link.style.display = "none";
            document.body.appendChild(link);
            link.href = URL.createObjectURL(blob);
            link.download = "scene.glb";
            link.click();
            document.body.removeChild(link);
          }

          if (exportType == "fleet") {
            uploadFleet(blob);
          }
        } else {
          console.error("GLB export failed: unexpected result", result);
        }
      },
      (error) => {
        console.error("An error occurred during export", error);
      },
      options
    );
  };
  return null;
}

function AtmosphereHud() {
  const timeOfDay = useEnvironmentStore((s) => s.timeOfDay);
  const setTimeOfDay = useEnvironmentStore((s) => s.setTimeOfDay);
  const shadowsEnabled = useEnvironmentStore((s) => s.shadowsEnabled);
  const setShadowsEnabled = useEnvironmentStore((s) => s.setShadowsEnabled);
  const showStreetDetails = useEnvironmentStore((s) => s.showStreetDetails);
  const setShowStreetDetails = useEnvironmentStore((s) => s.setShowStreetDetails);

  const presets: Array<{ id: TimeOfDay; label: string }> = [
    { id: "morning", label: "Morning" },
    { id: "afternoon", label: "Afternoon" },
    { id: "golden_hour", label: "Golden Hour" },
    { id: "night", label: "Night" },
  ];

  return (
    <div
      style={{
        position: "fixed",
        bottom: "2.35rem",
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 600,
        display: "flex",
        alignItems: "center",
        gap: "4px",
        padding: "5px 7px",
        borderRadius: "10px",
        backgroundColor: "rgba(11, 20, 32, 0.86)",
        border: "1px solid rgba(51, 65, 85, 0.85)",
        backdropFilter: "blur(8px)",
        boxShadow: "0 10px 28px rgba(2, 8, 23, 0.35)",
      }}
    >
      {presets.map((p) => {
        const active = timeOfDay === p.id;
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => setTimeOfDay(p.id)}
            style={{
              padding: "5px 9px",
              borderRadius: "6px",
              border: active ? "1px solid #38bdf8" : "1px solid transparent",
              background: active ? "#17365c" : "transparent",
              color: active ? "#f8fafc" : "#94a3b8",
              font: "600 11px system-ui, sans-serif",
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            {p.label}
          </button>
        );
      })}
      <div style={{ width: "1px", height: "16px", background: "#334155", margin: "0 3px" }} />
      <button
        type="button"
        onClick={() => setShadowsEnabled(!shadowsEnabled)}
        style={{
          padding: "5px 8px",
          borderRadius: "6px",
          border: shadowsEnabled ? "1px solid #315c8e" : "1px solid transparent",
          background: shadowsEnabled ? "#132944" : "transparent",
          color: shadowsEnabled ? "#dbeafe" : "#64748b",
          font: "600 11px system-ui, sans-serif",
          cursor: "pointer",
          whiteSpace: "nowrap",
        }}
      >
        Shadows
      </button>
      <button
        type="button"
        onClick={() => setShowStreetDetails(!showStreetDetails)}
        style={{
          padding: "5px 8px",
          borderRadius: "6px",
          border: showStreetDetails ? "1px solid #315c8e" : "1px solid transparent",
          background: showStreetDetails ? "#132944" : "transparent",
          color: showStreetDetails ? "#dbeafe" : "#64748b",
          font: "600 11px system-ui, sans-serif",
          cursor: "pointer",
          whiteSpace: "nowrap",
        }}
      >
        City Props
      </button>
    </div>
  );
}

export function Space({
  inspectorOpen,
  onInspectorOpenChange,
  indoorDataStatus,
  indoorDataError,
  onIndoorDataRetry,
  cameraView,
  onCameraViewChange,
}: {
  inspectorOpen: boolean;
  onInspectorOpenChange: (open: boolean) => void;
  indoorDataStatus: "idle" | "loading" | "loaded" | "error";
  indoorDataError: string;
  onIndoorDataRetry: () => void;
  cameraView: "orbit" | "topdown" | "walkthrough";
  onCameraViewChange: (view: "orbit" | "topdown" | "walkthrough") => void;
}) {
  const areas = useAreaStore((state) => state.areas);
  const indoorFeatures = useAreaStore((state) => state.indoorFeatures);
  const projection = useAreaStore((state) => state.projection);
  const timeOfDay = useEnvironmentStore((state) => state.timeOfDay);
  const shadowsEnabled = useEnvironmentStore((state) => state.shadowsEnabled);
  const detailQuality = useEnvironmentStore((state) => state.detailQuality);
  const showStreetDetails = useEnvironmentStore((state) => state.showStreetDetails);

  const [selectedBuildingId, setSelectedBuildingId] = useState<string | null>(null);
  const [floorViewBuildingId, setFloorViewBuildingId] = useState<string | null>(null);
  const [activeWalkthroughFloor, setActiveWalkthroughFloor] = useState(0);

  const urbanMats = useUrbanEnvironmentMaterials(timeOfDay);
  useEffect(() => {
    return () => {
      Object.values(urbanMats).forEach((m) => m.dispose());
    };
  }, [urbanMats]);

  useEffect(() => {
    if (cameraView === "walkthrough" && !selectedBuildingId) {
      onCameraViewChange("orbit");
    }
  }, [cameraView, onCameraViewChange, selectedBuildingId]);

  useEffect(() => {
    setSelectedBuildingId(null);
    setFloorViewBuildingId(null);
    setActiveWalkthroughFloor(0);
  }, [areas, projection]);

  // Ground plane dimensions — frozen at generation time via projection store.
  // Never recalculates on canvas/viewport resize.
  const { groundSceneWidth, groundSceneDepth } = useMemo(() => {
    if (!projection) return { groundSceneWidth: 0, groundSceneDepth: 0 };
    const { bbox, scaleX, scaleY } = projection;
    return {
      groundSceneWidth: (bbox.maxLng - bbox.minLng) * scaleX * 1.2,
      groundSceneDepth: (bbox.maxLat - bbox.minLat) * scaleY * 1.2,
    };
  }, [projection]);
  const sceneSpan = Math.max(groundSceneWidth, groundSceneDepth, 40);
  const cameraDistance = sceneSpan * 1.7;

  const buildingsData = useMemo(() => {
    if (!projection) return [];
    const { refLat, refLng, scaleX, scaleY } = projection;
    const result: Array<{
      buildingId: string;
      osmId: number;
      osmType: "way" | "relation";
      latitude: number;
      longitude: number;
      shape: THREE.Shape;
      height: number;
      floorCount: number;
      reportedFloorCount: number | null;
      heightIsEstimated: boolean;
      floorCountIsEstimated: boolean;
      blueprint: BuildingBlueprint;
      generatedGeom: ReturnType<typeof generateBuildingGeometry>;
      focusTarget: THREE.Vector3;
      focusDistance: number;
      tags: any;
      footprintArea: number;
      indoorOutline: THREE.Vector2[];
      indoorBounds: THREE.Box2;
      indoorFeatures: ProjectedIndoorFeature[];
    }> = [];
    areas.forEach((bld: any, index: number) => {
      if (!bld.geometry || bld.geometry.length < 3) return;
      const shapePoints = bld.geometry.map((pt: any) =>
        new THREE.Vector2((pt.lng - refLng) * scaleX, (pt.lat - refLat) * scaleY)
      );
      if (!shapePoints[0].equals(shapePoints[shapePoints.length - 1]))
        shapePoints.push(shapePoints[0]);
      const shape = new THREE.Shape(shapePoints);
      const bounds = new THREE.Box2().setFromPoints(shapePoints);
      const tags = bld.tags ?? {};
      const osmHeight = parseOsmHeight(tags.height);
      const osmLevels = parseOsmLevels(tags["building:levels"]);
      const requestedFloorCount = osmLevels !== null
        ? Math.max(1, Math.round(osmLevels))
        : Math.max(
            1,
            Math.round((osmHeight ?? DEFAULT_BUILDING_HEIGHT) / DEFAULT_FLOOR_HEIGHT)
          );
      const floorCount = Math.min(requestedFloorCount, MAX_BUILDING_FLOORS);
      const height = osmHeight ?? (
        osmLevels !== null
          ? Math.min(osmLevels, MAX_BUILDING_FLOORS) * REPORTED_LEVEL_HEIGHT
          : DEFAULT_BUILDING_HEIGHT
      );
      const footprintAreaScene = Math.abs(THREE.ShapeUtils.area(shapePoints.slice(0, -1)));
      const footprintAreaSqM = footprintAreaScene / (0.48 * 0.48);

      let sumLat = 0;
      let sumLng = 0;
      for (const pt of bld.geometry) {
        sumLat += pt.lat;
        sumLng += pt.lng;
      }
      const centroidLat = sumLat / bld.geometry.length;
      const centroidLng = sumLng / bld.geometry.length;

      const blueprint = generateBuildingBlueprint({
        id: bld.id ?? index,
        tags,
        centroidLat,
        centroidLng,
        footprintAreaSqM,
        heightMeters: height / 0.48,
        floorCount,
      });
      const generatedGeom = generateBuildingGeometry(shape, height, floorCount, blueprint);

      const focusTarget = new THREE.Vector3(
        (bounds.min.x + bounds.max.x) / 2,
        height / 2,
        -(bounds.min.y + bounds.max.y) / 2
      );
      const focusRadius = Math.max(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y, height, 8);
      result.push({
        buildingId: `${bld.id ?? "building"}-${index}`,
        osmId: Number.isSafeInteger(bld.osmId) ? Math.abs(bld.osmId) : Math.abs(Number(bld.id) || index + 1),
        osmType: bld.osmType === "relation" || bld.id < 0 ? "relation" : "way",
        latitude: centroidLat,
        longitude: centroidLng,
        shape,
        height,
        floorCount,
        reportedFloorCount: osmLevels,
        heightIsEstimated: osmHeight === null,
        floorCountIsEstimated: osmLevels === null,
        blueprint,
        generatedGeom,
        focusTarget,
        focusDistance: Math.max(16, focusRadius * 2.7),
        tags,
        footprintArea: footprintAreaScene,
        indoorOutline: shapePoints.slice(0, -1),
        indoorBounds: bounds,
        indoorFeatures: [],
      });
    });

    const projectedIndoorFeatures = indoorFeatures.flatMap((feature) => {
      const paths = feature.paths.map((path) => ({
        role: path.role,
        points: path.points.map(
          (point) =>
            new THREE.Vector2(
              (point.lon - refLng) * scaleX,
              (point.lat - refLat) * scaleY
            )
        ),
      }));
      const allPoints = paths.flatMap((path) => path.points);
      if (allPoints.length === 0) return [];
      const center = allPoints.reduce(
        (sum, point) => sum.add(point),
        new THREE.Vector2()
      ).multiplyScalar(1 / allPoints.length);
      return [{ id: feature.id, tags: feature.tags, paths, center }];
    });

    for (const feature of projectedIndoorFeatures) {
      const candidate = result
        .filter((building) => {
          if (!building.indoorBounds.containsPoint(feature.center)) return false;
          return (
            isPointInPolygon(feature.center, building.indoorOutline) ||
            building.indoorOutline.some(
              (point) => point.distanceTo(feature.center) < 0.25
            )
          );
        })
        .sort((a, b) => a.footprintArea - b.footprintArea)[0];
      candidate?.indoorFeatures.push(feature);
    }

    return result;
  }, [areas, indoorFeatures, projection]);

  // Clean GPU geometry disposal when area changes or component unmounts
  useEffect(() => {
    return () => {
      for (const b of buildingsData) {
        b.generatedGeom.plinthGeometry.dispose();
        b.generatedGeom.roofGeometry.dispose();
        b.generatedGeom.fallbackSilhouetteGeometry.dispose();
        b.generatedGeom.sections.forEach((s) => s.geometry.dispose());
        b.generatedGeom.revealGeometries.forEach((g) => g.dispose());
      }
    };
  }, [buildingsData]);

  const detailEntries = useMemo<BuildingDetailEntry[]>(
    () =>
      buildingsData.map((b) => ({
        buildingId: b.buildingId,
        worldCenter: b.generatedGeom.worldCenter,
        boundingRadius: b.generatedGeom.boundingRadius,
        details: b.generatedGeom.details,
      })),
    [buildingsData]
  );

  const buildingBoundsList = useMemo(
    () =>
      buildingsData.map((b) => ({
        box: b.indoorBounds,
        outline: b.indoorOutline,
      })),
    [buildingsData]
  );

  const selectedBuilding = buildingsData.find(
    (item) => item.buildingId === selectedBuildingId
  );
  const walkthroughWalls = useMemo(() => {
    if (!selectedBuilding) return [];
    const mappedWalls = selectedBuilding.indoorFeatures
      .filter((feature) => feature.tags.indoor === "wall")
      .flatMap((feature) =>
        feature.paths.flatMap((path) =>
          path.points.slice(1).map((end, index) => [
            path.points[index],
            end,
          ] as [THREE.Vector2, THREE.Vector2])
        )
      );
    return mappedWalls.length > 0
      ? mappedWalls
      : generateDemoInterior(selectedBuilding.shape, activeWalkthroughFloor).wallSegments;
  }, [selectedBuilding, activeWalkthroughFloor]);

  const handleFloorViewActiveChange = useMemo(
    () => (id: string, active: boolean) => {
      setFloorViewBuildingId((current) => {
        if (active) return id;
        return current === id ? null : current;
      });
    },
    []
  );

  return (
    <div className="mapforge-scene">
      <SceneErrorBoundary>
      <Canvas
        shadows
        dpr={[1, 1.75]}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}
        camera={{
          fov: 55,
          near: 0.1,
          far: Math.max(7000, sceneSpan * 8),
          position: [cameraDistance * 0.72, cameraDistance * 0.82, cameraDistance * 1.1],
        }}
      >
      <AtmosphereRig
        timeOfDay={timeOfDay}
        shadowsEnabled={shadowsEnabled}
        sceneSpan={sceneSpan}
      />
      <GroundPlane
        sceneWidth={groundSceneWidth}
        sceneDepth={groundSceneDepth}
        timeOfDay={timeOfDay}
      />
      <GreenMeshes parkMat={urbanMats.parkMat} />
      <WaterPolygonMeshes waterMat={urbanMats.waterMat} />
      <ForestMeshes forestMat={urbanMats.forestMat} />
      <WaterRibbonMeshes waterMat={urbanMats.waterMat} />
      <RailwayMeshes />
      <RoadMeshes
        roadMat={urbanMats.roadMat}
        sidewalkMat={urbanMats.sidewalkMat}
        pathMat={urbanMats.pathMat}
      />
      <StreetFurnitureAndVegetation
        visible={showStreetDetails && buildingsData.length > 0}
        buildingBoundsList={buildingBoundsList}
        timeOfDay={timeOfDay}
      />
      <InstancedCityDetails
        entries={detailEntries}
        hiddenBuildingId={floorViewBuildingId}
        timeOfDay={timeOfDay}
        detailQuality={detailQuality}
      />
      {buildingsData.map((item) => (
        <Building
          key={item.buildingId}
          buildingId={item.buildingId}
          osmId={item.osmId}
          osmType={item.osmType}
          latitude={item.latitude}
          longitude={item.longitude}
          shape={item.shape}
          height={item.height}
          floorCount={item.floorCount}
          reportedFloorCount={item.reportedFloorCount}
          heightIsEstimated={item.heightIsEstimated}
          floorCountIsEstimated={item.floorCountIsEstimated}
          blueprint={item.blueprint}
          generatedGeom={item.generatedGeom}
          timeOfDay={timeOfDay}
          onFloorViewActiveChange={handleFloorViewActiveChange}
          indoorFeatures={item.indoorFeatures}
          indoorDataStatus={indoorDataStatus}
          indoorDataError={indoorDataError}
          onIndoorDataRetry={onIndoorDataRetry}
          cameraView={cameraView}
          onCameraViewChange={onCameraViewChange}
          activeWalkthroughFloor={activeWalkthroughFloor}
          onWalkthroughFloorChange={setActiveWalkthroughFloor}
          isSelected={selectedBuildingId === item.buildingId}
          inspectorOpen={inspectorOpen}
          onInspectorOpenChange={onInspectorOpenChange}
          onSelect={(id) => {
            if (id === null && selectedBuildingId === item.buildingId && !inspectorOpen) {
              onInspectorOpenChange(true);
              return;
            }
            setSelectedBuildingId((current) => (current === id ? null : id));
            onCameraViewChange("orbit");
            if (id) onInspectorOpenChange(true);
          }}
          tags={item.tags}
        />
      ))}
      {cameraView === "walkthrough" && selectedBuilding ? (
        <FirstPersonWalkthrough
          key={`${selectedBuilding.buildingId}-${activeWalkthroughFloor}`}
          shape={selectedBuilding.shape}
          floorLevel={activeWalkthroughFloor}
          floorHeight={selectedBuilding.height / selectedBuilding.floorCount}
          wallSegments={walkthroughWalls}
          onExit={() => onCameraViewChange("orbit")}
        />
      ) : (
        <Car
          focusTarget={selectedBuilding?.focusTarget ?? null}
          focusDistance={selectedBuilding?.focusDistance ?? sceneSpan}
          topDown={cameraView === "topdown"}
        />
      )}
      <Export />
      </Canvas>
      </SceneErrorBoundary>
      {buildingsData.length > 0 && cameraView !== "walkthrough" && <AtmosphereHud />}
    </div>
  );
}
