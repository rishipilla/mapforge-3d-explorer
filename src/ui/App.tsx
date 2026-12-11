import { css, keyframes } from "@emotion/react";
import { Space } from "../three/Space";
import { FullscreenModal } from "../components/FullscreenModal";
import { Title } from "@/components/text/Title";
import { Description } from "@/components/text/Description";
import { Column } from "@/components/flex/Column";
import { MapComponent, MapComponentRef } from "@/components/map/SelectMap";
import { useEffect, useRef, useState } from "react";
import {
  Button,
  NextButton,
  PrevButton,
} from "@/components/button/BottomButton";
import { Building } from "@/components/map/Processing";
import { ChevronLeft, ChevronRight, Download, Loader2, Search } from "lucide-react";
import L from "leaflet";
import { useAreaStore } from "@/state/areaStore";
import type { IndoorFeature, PolygonRing, PolylineElem } from "@/state/areaStore";
import { useActionStore } from "@/state/exportStore";
import { Modal } from "@/components/modal/Modal";
import { TopNav } from "@/components/nav/TopNav";
import { getCookie } from "@/utils/cookie";
import { Row } from "@/components/flex/Row";
import instanceFleet from "@/api/axios";
import { createOverpassClient } from "@/services/overpassClient";
import { createGenerationWorkflow } from "@/services/generationWorkflow";

const IconSize = css({
  width: "14px",
  height: "14px",
});

const spinAnimation = keyframes`
from { transform: rotate(0deg); }
to { transform: rotate(360deg); }
`;
const indeterminateProgress = keyframes`
0% { transform: translateX(-110%); }
100% { transform: translateX(340%); }
`;

// ── OSM polygon helpers ────────────────────────────────────────────────────────

/**
 * Given an OSM element (way or relation), return one or more closed rings
 * of lat/lon points representing its outer boundary.
 *
 * - Way: geometry is directly on the element.
 * - Relation: outer boundary lives in members with role="outer".
 */
function extractOuterRings(el: any): Array<Array<{ lat: number; lon: number }>> {
  if (el.type === "way" && el.geometry?.length >= 3) {
    return [el.geometry.map((pt: any) => ({ lat: pt.lat, lon: pt.lon }))];
  }
  if (el.type === "relation" && Array.isArray(el.members)) {
    return el.members
      .filter((m: any) => m.role === "outer" && m.geometry?.length >= 3)
      .map((m: any) => m.geometry.map((pt: any) => ({ lat: pt.lat, lon: pt.lon })));
  }
  return [];
}

/**
 * Converts a list of OSM elements into flat PolygonRing items.
 * Each ring gets a unique key from element id + ring index.
 */
function toPolygonRings(els: any[]): PolygonRing[] {
  const out: PolygonRing[] = [];
  for (const el of els) {
    const rings = extractOuterRings(el);
    rings.forEach((ring, ri) => {
      out.push({ key: `${el.id}-${ri}`, ring, tags: el.tags ?? {} });
    });
  }
  return out;
}

// ── ──────────────────────────────────────────────────────────────────────────

const BOX_HALF_LAT: Record<"small" | "medium" | "large", number> = {
  small: 0.0018,
  medium: 0.0072,
  large: 0.029,
};

const OPTIONAL_LAYER_LABELS = [
  "roads and bridges",
  "water and waterways",
  "parks and vegetation",
  "railways",
  "indoor features and building parts",
];

function createOptionalLayersQuery(bbox: string) {
  return `[out:json][timeout:12];(way["highway"](${bbox});way["natural"="water"](${bbox});relation["natural"="water"](${bbox});way["waterway"~"^(river|stream|canal)$"](${bbox});way["natural"="wood"](${bbox});way["landuse"="forest"](${bbox});way["landuse"="grass"](${bbox});way["natural"="grassland"](${bbox});way["leisure"="park"](${bbox});relation["leisure"="park"](${bbox});way["railway"="rail"](${bbox});nwr["indoor"~"^(room|corridor|wall|door|window|ceiling|level)$"](${bbox});nwr["entrance"](${bbox});nwr["door"](${bbox});nwr["window"](${bbox});nwr["building:part"](${bbox}););out body geom;`;
}

function App() {
  const [isNextButtonDisabled, setIsNextButtonDisabled] = useState(true);
  const [areaData, setAreaData] = useState([]);
  const [steps, setSteps] = useState(["front", "processing"]);
  const [step, setStep] = useState(0);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [cameraView, setCameraView] = useState<"orbit" | "topdown" | "walkthrough">("orbit");
  const [isWarnModal, setIsWarnModal] = useState(false);
  const [isExportModal, setIsExportModal] = useState(false);
  const [isFleetLogin, setIsFleetLogin] = useState(false);
  const [isFleetModal, setIsFleetModal] = useState(false);
  const [spaceList, setSpaceList] = useState([]);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [isFetchingBuildings, setIsFetchingBuildings] = useState(false);
  const [hasFetchedBuildings, setHasFetchedBuildings] = useState(false);
  const [indoorDataStatus, setIndoorDataStatus] = useState<
    "idle" | "loading" | "loaded" | "error"
  >("idle");
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [externalBounds, setExternalBounds] = useState<L.LatLngBounds | null>(null);
  const [boxSize, setBoxSize] = useState<"small" | "medium" | "large">("small");
  const [buildProgress, setBuildProgress] = useState(0);
  const [buildStatus, setBuildStatus] = useState("");
  const [fetchError, setFetchError] = useState("");
  const [failedOptionalLayers, setFailedOptionalLayers] = useState<string[]>([]);
  const mapRef = useRef<MapComponentRef>(null);
  const requestControllerRef = useRef<AbortController | null>(null);
  const requestInFlightRef = useRef(false);
  const generationWorkflowRef = useRef(createGenerationWorkflow());
  const overpassClientRef = useRef(createOverpassClient());

  const buildBoundsFromCenter = (lat: number, lon: number, size: "small" | "medium" | "large") => {
    const dLat = BOX_HALF_LAT[size];
    const dLng = dLat / Math.cos((lat * Math.PI) / 180);
    return new L.LatLngBounds([lat - dLat, lon - dLng], [lat + dLat, lon + dLng]);
  };

  const setCenter = useAreaStore((state) => state.setCenter);
  const appendAreas = useAreaStore((state) => state.appendAreas);
  const setRoads = useAreaStore((state) => state.setRoads);
  const setIndoorFeatures = useAreaStore((state) => state.setIndoorFeatures);
  const setParks = useAreaStore((state) => state.setParks);
  const setWaterPolygons = useAreaStore((state) => state.setWaterPolygons);
  const setRivers = useAreaStore((state) => state.setRivers);
  const setStreams = useAreaStore((state) => state.setStreams);
  const setForests = useAreaStore((state) => state.setForests);
  const setRailways = useAreaStore((state) => state.setRailways);
  const setProjection = useAreaStore((state) => state.setProjection);
  const setAction = useActionStore((state) => state.setAction);
  const setFleet = useActionStore((state) => state.setFleet);
  const includeGroundPlane = useActionStore((state) => state.includeGroundPlane);
  const setIncludeGroundPlane = useActionStore((state) => state.setIncludeGroundPlane);

  const checkIsBig = () => {
    const a = areaData[0].lat - areaData[1].lat;
    const b = areaData[0].lng - areaData[1].lng;

    console.log(a + b);

    if (a + b > 0.2) {
      return true;
    } else {
      return false;
    }
  };

  const exportFile = () => {
    setAction(true);
  };

  const exportFleet = () => {
    setAction(true);
  };

  const getFleetSpaces = async () => {
    const getSpace: any = await instanceFleet.get("space");

    setSpaceList([
      ...getSpace.data.spaces.map((item) => {
        return {
          ...item,
          key: item.id,
        };
      }),
    ]);
  };

  const putGlbOnFleetSpace = (spaceId) => {
    setFleet(spaceId, "fleet");
    setTimeout(() => {
      exportFleet();
    }, 100);
  };

  const loadFleetSpace = () => {
    getFleetSpaces();
    setIsFleetModal(true);
  };

  const checkFleetLogin = () => {
    try {
      const isCookie = getCookie("token");
      if (isCookie) {
        setIsFleetLogin(true);
      }
    } catch (error) {}
  };

  const handleDone = (data) => {
    // Map move/zoom events can arrive while the generation overlay is opening.
    // Keep the request's selected bounds stable once generation has started.
    if (generationWorkflowRef.current.isRunning) return;
    requestControllerRef.current?.abort();
    setFetchError("");
    setAreaData(data);
    setCenter(data);
    console.log(data, "AAEE");
    setIsNextButtonDisabled(false);
    setBuildings([]);
    setHasFetchedBuildings(false);
    setIndoorFeatures([]);
    setIndoorDataStatus("idle");
  };

  const handleRemove = () => {
    if (generationWorkflowRef.current.isRunning) return;
    requestControllerRef.current?.abort();
    setAreaData([]);
    setIsNextButtonDisabled(true);
    setBuildings([]);
    setHasFetchedBuildings(false);
    setIndoorFeatures([]);
    setIndoorDataStatus("idle");
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) return;
    setIsSearching(true);
    setSearchError("");
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(searchQuery)}&format=json&limit=1`,
        { headers: { "Accept-Language": "en" } }
      );
      const results = await res.json();
      if (!results.length) {
        setSearchError("No results found. Try a different name.");
        return;
      }
      const { lat, lon } = results[0];
      const bounds = buildBoundsFromCenter(parseFloat(lat), parseFloat(lon), boxSize);
      setExternalBounds(bounds);
      mapRef.current?.flyToBounds(bounds);
    } catch {
      setSearchError("Search failed. Please try again.");
    } finally {
      setIsSearching(false);
    }
  };

  const requestBuildings = async (optionalOnly = false): Promise<boolean> => {
    if (requestInFlightRef.current) return false;
    requestInFlightRef.current = true;
    const controller = new AbortController();
    requestControllerRef.current = controller;
    setIsFetchingBuildings(true);
    setIndoorDataStatus(optionalOnly ? "loading" : "idle");
    setFetchError("");
    setFailedOptionalLayers([]);
    setBuildProgress(4);
    setBuildStatus("Connecting to OpenStreetMap…");
    const requestTimeout = window.setTimeout(() => {
      controller.abort(new DOMException("Map data request timed out after 40 seconds. Please retry with a smaller area.", "TimeoutError"));
    }, 40_000);

    try {
    const lats = areaData.map((point: L.LatLng) => point.lat);
    const lngs = areaData.map((point: L.LatLng) => point.lng);
    const south = Math.min(...lats);
    const north = Math.max(...lats);
    const west = Math.min(...lngs);
    const east = Math.max(...lngs);
    if (![south, north, west, east].every(Number.isFinite) || south < -90 || north > 90 || west < -180 || east > 180 || south >= north || west >= east) {
      throw new Error("The selected map bounds are invalid. Adjust the selection and retry.");
    }

    // Lock projection parameters at generation time — never recalculated on resize.
    const SCENE_SCALE = 51000;
    const refLat = (north + south) / 2;
    const refLng = (east + west) / 2;
    setProjection({
      refLat,
      refLng,
      scaleX: SCENE_SCALE * Math.cos((refLat * Math.PI) / 180),
      scaleY: SCENE_SCALE,
      bbox: {
        minLat: Math.min(south, north),
        maxLat: Math.max(south, north),
        minLng: Math.min(west, east),
        maxLng: Math.max(west, east),
      },
    });

    const bbox = `${south},${west},${north},${east}`;
    const _legacyQuery = `[out:json][timeout:25];(` +
      // ── existing ──────────────────────────────────────
      `way["building"](${bbox});` +
      `relation["building"](${bbox});` +
      `way["highway"](${bbox});` +
      // Indoor mapping and building parts are optional OSM features.
      `nwr["indoor"~"^(room|corridor|wall|door|window|ceiling|level)$"](${bbox});` +
      `nwr["entrance"](${bbox});` +
      `nwr["door"](${bbox});` +
      `nwr["window"](${bbox});` +
      `nwr["building:part"](${bbox});` +
      // ── water ─────────────────────────────────────────
      `way["natural"="water"](${bbox});` +
      `relation["natural"="water"](${bbox});` +
      `way["waterway"="river"](${bbox});` +
      `way["waterway"="stream"](${bbox});` +
      `way["waterway"="canal"](${bbox});` +
      `way["waterway"="dam"](${bbox});` +
      `way["natural"="coastline"](${bbox});` +
      // ── vegetation / green space ───────────────────────
      `way["natural"="wood"](${bbox});` +
      `relation["natural"="wood"](${bbox});` +
      `way["landuse"="forest"](${bbox});` +
      `relation["landuse"="forest"](${bbox});` +
      `way["landuse"="grass"](${bbox});` +
      `way["natural"="grassland"](${bbox});` +
      `way["leisure"="park"](${bbox});` +
      `relation["leisure"="park"](${bbox});` +
      `way["natural"="beach"](${bbox});` +
      // ── infrastructure ────────────────────────────────
      `way["railway"="rail"](${bbox});` +
      `way["landuse"="parking"](${bbox});` +
    `);out body geom;`;
      void _legacyQuery;
      const query = `[out:json][timeout:15];(way["building"](${bbox});relation["building"](${bbox}););out body geom;`;
      setBuildStatus("Downloading building footprints…");
      let data = optionalOnly
        ? { elements: buildings.filter((building) => building.geometry).map((building) => ({ type: building.osmType ?? (building.id < 0 ? "relation" : "way"), id: building.osmId ?? Math.abs(building.id), tags: building.tags, geometry: building.geometry!.map((point) => ({ lat: point.lat, lon: point.lng })) })) }
        : await overpassClientRef.current.request(query, controller.signal);
      const buildingResponseSummary = {
        version: optionalOnly ? "cached building footprints" : data.version,
        generator: optionalOnly ? "not refetched" : data.generator,
        elements: data.elements.length,
        buildingTagged: data.elements.filter((element: any) => Boolean(element?.tags?.building)).length,
        geometryElements: data.elements.filter((element: any) => Array.isArray(element?.geometry)).length,
      };
      setBuildProgress(42);
      setBuildStatus("Processing building geometry…");

      const seenBuildingIds = new Set<string>();
      const blds: Building[] = data.elements.flatMap((element: any) => {
        const sourceId = `${element.type}/${element.id}`;
        if (!element.tags?.building || !Number.isFinite(element.id) || seenBuildingIds.has(sourceId)) return [];
        const rings = extractOuterRings(element).filter((ring) => ring.length >= 4);
        if (!rings.length) return [];
        seenBuildingIds.add(sourceId);
        // Multipolygon building relations can contain several outer rings; render the largest footprint.
        const ring = rings.sort((a, b) => b.length - a.length)[0];
        return [{
          id: element.type === "relation" ? -Math.abs(element.id) : element.id,
          osmId: Math.abs(element.id),
          osmType: element.type === "relation" ? "relation" : "way",
          tags: element.tags,
          geometry: ring.map((point) => ({ lat: point.lat, lng: point.lon })),
        }];
      });

      if (controller.signal.aborted) return false;
      if (blds.length === 0) throw new Error("No valid building footprints were found in this area. Select a smaller or denser area and retry.");
      setBuildProgress(58);
      setBuildStatus(`Building ${blds.length} structures from mapped footprints…`);
      setBuildings(blds);
      appendAreas(blds);
      setHasFetchedBuildings(true);
      setStep(2);

      const extrasQuery = createOptionalLayersQuery(bbox);
      setBuildProgress(68);
      setBuildStatus("Loading roads, landscape and mapped interior details…");
      let optionalLayersLoaded = true;
      try {
        data = await overpassClientRef.current.request(extrasQuery, controller.signal);
      } catch (optionalError) {
        if (controller.signal.aborted && controller.signal.reason?.name !== "TimeoutError") {
          setFetchError("Optional map-layer loading was canceled. Building footprints remain available.");
        } else {
          console.error("Optional OSM layer request failed:", optionalError);
          const detail = controller.signal.reason?.name === "TimeoutError"
            ? controller.signal.reason.message
            : optionalError instanceof Error ? optionalError.message : "Unknown network error";
          setFetchError(`Buildings are ready. Failed optional layers: ${OPTIONAL_LAYER_LABELS.join(", ")}. ${detail}`);
        }
        setFailedOptionalLayers(OPTIONAL_LAYER_LABELS);
        optionalLayersLoaded = false;
        data = { elements: [] };
      }
      setBuildProgress(88);
      setBuildStatus("Preparing streets, landscape and indoor features…");

      const indoorFeatures: IndoorFeature[] = data.elements.flatMap((element: any) => {
        const tags = element.tags ?? {};
        const isIndoorFeature = [
          "room",
          "corridor",
          "wall",
          "door",
          "window",
          "ceiling",
          "level",
        ].includes(tags.indoor);
        const isIndoorRelated =
          isIndoorFeature ||
          Boolean(tags.level) ||
          Boolean(tags.entrance) ||
          Boolean(tags.door) ||
          Boolean(tags.window) ||
          Boolean(tags["building:part"]);
        if (!isIndoorRelated) return [];

        const paths: IndoorFeature["paths"] = [];
        if (
          element.type === "node" &&
          Number.isFinite(element.lat) &&
          Number.isFinite(element.lon)
        ) {
          paths.push({
            role: "point",
            points: [{ lat: element.lat, lon: element.lon }],
          });
        } else if (Array.isArray(element.geometry)) {
          paths.push({
            role: element.geometry.length >= 4 ? "outer" : "line",
            points: element.geometry.map((point: any) => ({
              lat: point.lat,
              lon: point.lon,
            })),
          });
        } else if (Array.isArray(element.members)) {
          for (const member of element.members) {
            if (!Array.isArray(member.geometry) || member.geometry.length < 2) continue;
            paths.push({
              role: member.role || "line",
              points: member.geometry.map((point: any) => ({
                lat: point.lat,
                lon: point.lon,
              })),
            });
          }
        }

        return [{ id: element.id, type: element.type, tags, paths }];
      });

      const rdElems = data.elements
        .filter((el: any) => el.tags?.highway && el.geometry?.length >= 2)
        .map((el: any) => ({
          id: el.id,
          tags: el.tags,
          geometry: el.geometry.map((pt: any) => ({ lat: pt.lat, lon: pt.lon })),
        }));

      // ── Phase 1: Parks (leisure=park + landuse=grass + natural=grassland) ──
      const parkElems = data.elements.filter(
        (el: any) =>
          el.tags?.leisure === "park" ||
          el.tags?.landuse === "grass" ||
          el.tags?.natural === "grassland"
      );
      const parsedParks: PolygonRing[] = toPolygonRings(parkElems);

      // ── Phase 1: Water polygons (natural=water) ──────────────────────────
      const waterPolyElems = data.elements.filter(
        (el: any) => el.tags?.natural === "water"
      );

      // ── Diagnostic: water polygon extraction ─────────────────────────────
      {
        const waterWays = waterPolyElems.filter((e: any) => e.type === "way");
        const waterRels = waterPolyElems.filter((e: any) => e.type === "relation");
        console.group(`Water polygons diagnostic (${waterPolyElems.length} total)`);
        console.log(`  ways:      ${waterWays.length}`);
        console.log(`  relations: ${waterRels.length}`);

        let relSucceeded = 0;
        let relSkipped = 0;
        for (const rel of waterRels) {
          const members = Array.isArray(rel.members) ? rel.members : [];
          const outerWithGeom  = members.filter((m: any) => m.role === "outer" && m.geometry?.length >= 3);
          const outerNoGeom    = members.filter((m: any) => m.role === "outer" && !(m.geometry?.length >= 3));
          const innerCount     = members.filter((m: any) => m.role === "inner").length;
          const otherCount     = members.filter((m: any) => m.role !== "outer" && m.role !== "inner").length;

          if (outerWithGeom.length > 0) {
            relSucceeded++;
          } else {
            relSkipped++;
          }

          console.group(
            `  relation ${rel.id} "${rel.tags?.name ?? "(unnamed)"}" — ` +
            `outer: ${outerWithGeom.length} ok / ${outerNoGeom.length} no-geom, ` +
            `inner: ${innerCount}, other-role: ${otherCount}`
          );
          if (outerNoGeom.length > 0) {
            console.warn(`    ⚠ ${outerNoGeom.length} outer member(s) missing geometry:`,
              outerNoGeom.map((m: any) => ({ ref: m.ref, role: m.role, geomLen: m.geometry?.length ?? 0 }))
            );
          }
          if (members.length === 0) {
            console.warn(`    ⚠ relation has no members at all — out body geom may not have returned member geometry`);
          }
          console.groupEnd();
        }

        console.log(`  ─────────────────────────────`);
        console.log(`  relations succeeded (≥1 outer ring): ${relSucceeded}`);
        console.log(`  relations skipped   (0 outer rings):  ${relSkipped}`);
        console.groupEnd();
      }

      const parsedWaterPolygons: PolygonRing[] = toPolygonRings(waterPolyElems);

      // ── Phase 2: Rivers (waterway=river|canal) ────────────────────────────
      const riverElems: PolylineElem[] = data.elements
        .filter(
          (el: any) =>
            (el.tags?.waterway === "river" || el.tags?.waterway === "canal") &&
            el.geometry?.length >= 2
        )
        .map((el: any) => ({
          id: el.id,
          tags: el.tags,
          geometry: el.geometry.map((pt: any) => ({ lat: pt.lat, lon: pt.lon })),
        }));

      // ── Phase 2: Streams ──────────────────────────────────────────────────
      const streamElems: PolylineElem[] = data.elements
        .filter(
          (el: any) => el.tags?.waterway === "stream" && el.geometry?.length >= 2
        )
        .map((el: any) => ({
          id: el.id,
          tags: el.tags,
          geometry: el.geometry.map((pt: any) => ({ lat: pt.lat, lon: pt.lon })),
        }));

      // ── Phase 3: Forests (natural=wood + landuse=forest) ─────────────────
      const forestElems = data.elements.filter(
        (el: any) => el.tags?.natural === "wood" || el.tags?.landuse === "forest"
      );
      const parsedForests: PolygonRing[] = toPolygonRings(forestElems);

      // ── Phase 4: Railways ─────────────────────────────────────────────────
      const railwayElems: PolylineElem[] = data.elements
        .filter(
          (el: any) => el.tags?.railway === "rail" && el.geometry?.length >= 2
        )
        .map((el: any) => ({
          id: el.id,
          tags: el.tags,
          geometry: el.geometry.map((pt: any) => ({ lat: pt.lat, lon: pt.lon })),
        }));

      // ── Feature counts for console survey ─────────────────────────────────────
      const els = data.elements as any[];
      const count = (pred: (el: any) => boolean) => els.filter(pred).length;
      console.group("OSM Features Available:");
      console.log("  selected bounds:", bbox);
      console.log("  building response:", buildingResponseSummary);
      console.log("  optional response:", { version: data.version, generator: data.generator, elements: els.length });
      console.log(`  valid building footprints generated: ${blds.length}`);
      console.log(`  indoor features:${indoorFeatures.length}`);
      console.log(`  roads/paths:    ${rdElems.length}`);
      console.log(`  bridges:        ${rdElems.filter((e: any) => e.tags?.bridge === "yes").length}`);
      console.log(`  railways:       ${count((e) => e.tags?.railway === "rail")}`);
      console.log(`  water polygons: ${count((e) => e.tags?.natural === "water")}`);
      console.log(`  rivers:         ${count((e) => e.tags?.waterway === "river")}`);
      console.log(`  streams:        ${count((e) => e.tags?.waterway === "stream")}`);
      console.log(`  canals:         ${count((e) => e.tags?.waterway === "canal")}`);
      console.log(`  dams:           ${count((e) => e.tags?.waterway === "dam")}`);
      console.log(`  coastline:      ${count((e) => e.tags?.natural === "coastline")}`);
      console.log(`  forests/woods:  ${count((e) => e.tags?.natural === "wood" || e.tags?.landuse === "forest")}`);
      console.log(`  grass:          ${count((e) => e.tags?.landuse === "grass")}`);
      console.log(`  parks:          ${count((e) => e.tags?.leisure === "park")}`);
      console.log(`  beaches:        ${count((e) => e.tags?.natural === "beach")}`);
      console.log(`  parking lots:   ${count((e) => e.tags?.landuse === "parking")}`);
      console.log(`  ─────────────────────────────`);
      console.log(`  total elements: ${els.length}`);
      console.log("  sample elements:", els.slice(0, 5).map((element: any) => ({ type: element.type, id: element.id, tags: element.tags, geometryPoints: element.geometry?.length ?? element.members?.reduce((sum: number, member: any) => sum + (member.geometry?.length ?? 0), 0) ?? 0 })));
      console.groupEnd();

      setRoads(rdElems);
      setIndoorFeatures(indoorFeatures);
      setParks(parsedParks);
      setWaterPolygons(parsedWaterPolygons);
      setRivers(riverElems);
      setStreams(streamElems);
      setForests(parsedForests);
      setRailways(railwayElems);
      setIndoorDataStatus(optionalLayersLoaded ? "loaded" : "error");
      if (optionalLayersLoaded) setFailedOptionalLayers([]);
      setBuildStatus("Finalizing scene…");
      setBuildProgress(100);
      setBuildStatus(optionalLayersLoaded ? "Map ready" : "Buildings ready; optional layers need retry");
      return true;
    } catch (error) {
      if (controller.signal.aborted && controller.signal.reason?.name !== "TimeoutError") {
        setBuildProgress(0);
        setBuildStatus("");
        setIndoorDataStatus("idle");
        return false;
      }
      const msg = controller.signal.reason?.name === "TimeoutError"
        ? controller.signal.reason.message
        : error instanceof Error
          ? error.message
          : "Network request failed. Check your connection and retry.";
      setFetchError(`Failed to fetch map data: ${msg}`);
      setIndoorDataStatus("error");
      setBuildProgress(0);
      setBuildStatus("");
      return false;
    } finally {
      requestInFlightRef.current = false;
      if (requestControllerRef.current === controller) requestControllerRef.current = null;
      clearTimeout(requestTimeout);
      setIsFetchingBuildings(false);
      if (controller.signal.aborted) {
        setBuildProgress(0);
        setBuildStatus("");
      }
    }
  };

  const runGeneration = async (returnStep: number, optionalOnly = false) => {
    if (optionalOnly) return requestBuildings(true);
    return generationWorkflowRef.current.run(() => requestBuildings(optionalOnly), setStep, returnStep);
  };

  const generate = () => runGeneration(0);

  const retryIndoorData = () => runGeneration(step === 2 ? 2 : 0, step === 2 && hasFetchedBuildings);

  const handleClickNextStep = () => {
    if (step === 0) {
      if (checkIsBig()) { setIsWarnModal(true); return; }
      generate();
    }
  };

  const handleClickPrevStep = () => {
    setStep(step - 1);
  };

  const handleClickExport = () => {
    setIsExportModal(true);
  };

  useEffect(() => {
    checkFleetLogin();
    return () => {
      requestControllerRef.current?.abort();
    };
  }, []);

  return (
    <div css={css({ height: "100%", width: "100%", background: "#101a28" })}>
      <TopNav
        step={step}
        inspectorOpen={inspectorOpen}
        onMapClick={() => setStep(0)}
        onInspectorToggle={() => setInspectorOpen((open) => !open)}
        onSettingsClick={() => setIsExportModal(true)}
      />
      {(isFetchingBuildings || fetchError) && step === 2 && (
        <div role="status" aria-live="polite" css={css({ position: "absolute", zIndex: 10000, top: "4.5rem", left: "50%", transform: "translateX(-50%)", width: "min(560px, calc(100vw - 2rem))", boxSizing: "border-box", padding: "0.65rem 0.9rem", borderRadius: 8, background: fetchError ? "#fff7ed" : "#eff6ff", color: fetchError ? "#9a3412" : "#1e3a8a", border: fetchError ? "1px solid #fed7aa" : "1px solid #bfdbfe", boxShadow: "0 4px 16px rgba(0,0,0,.18)" })}>
          <div>{isFetchingBuildings ? buildStatus : fetchError}</div>
          {isFetchingBuildings && <div aria-label="Optional layer progress" css={css({ marginTop: 7, height: 4, borderRadius: 8, background: "#dbeafe", overflow: "hidden" })}><div css={css({ width: `${buildProgress}%`, height: "100%", background: "#2563eb", transition: "width 0.25s ease" })} /></div>}
          {fetchError && failedOptionalLayers.length > 0 && <div css={css({ marginTop: 4, fontSize: 12 })}>Failed layers: {failedOptionalLayers.join(", ")}</div>}
          <div css={css({ display: "flex", gap: 12, marginTop: 6, justifyContent: "flex-end" })}>
            {isFetchingBuildings ? <button onClick={() => requestControllerRef.current?.abort()} css={css({ border: 0, background: "transparent", color: "inherit", textDecoration: "underline", cursor: "pointer" })}>Cancel layer loading</button> : failedOptionalLayers.length > 0 ? <button onClick={retryIndoorData} css={css({ border: 0, background: "transparent", color: "inherit", textDecoration: "underline", cursor: "pointer", fontWeight: 700 })}>Retry missing layers</button> : null}
            {fetchError && !isFetchingBuildings && <button onClick={() => setFetchError("")} css={css({ border: 0, background: "transparent", color: "inherit", textDecoration: "underline", cursor: "pointer" })}>Dismiss</button>}
          </div>
        </div>
      )}

      <FullscreenModal isOpen={steps[step] == "front"}>
        <Column gap="1rem">
          <Column gap="0.5rem">
            <Title>Generate 3d map</Title>
            <Description>
              Tools to create 3D maps based on maps and export them in GLB
              format
            </Description>
          </Column>
          <div css={css({ display: "flex", gap: "0.5rem", alignItems: "center" })}>
            <input
              type="text"
              placeholder="Search city or place..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSearch()}
              css={css({
                flex: 1,
                padding: "0.5rem 0.75rem",
                borderRadius: "8px",
                border: "1px solid rgba(0,0,0,0.15)",
                fontSize: "14px",
                outline: "none",
                "&:focus": { borderColor: "#007bff", boxShadow: "0 0 0 2px rgba(0,123,255,0.2)" },
              })}
            />
            <button
              onClick={handleSearch}
              disabled={isSearching}
              css={css({
                display: "flex",
                alignItems: "center",
                gap: "0.4rem",
                padding: "0.5rem 1rem",
                borderRadius: "8px",
                border: "none",
                backgroundColor: "#007bff",
                color: "#fff",
                fontSize: "14px",
                cursor: isSearching ? "not-allowed" : "pointer",
                opacity: isSearching ? 0.7 : 1,
                "&:hover": { backgroundColor: "#0069d9" },
              })}
            >
              {isSearching ? <Loader2 css={css({ width: 14, height: 14, animation: `${spinAnimation} 1s linear infinite` })} /> : <Search css={css({ width: 14, height: 14 })} />}
              Search
            </button>
          </div>
          {searchError && (
            <div css={css({ color: "#ef4444", fontSize: "13px", marginTop: "-0.25rem" })}>
              {searchError}
            </div>
          )}
          {fetchError && (
            <div css={css({ color: "#ef4444", fontSize: "13px", padding: "0.5rem 0.75rem", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: "8px" })}>
              {fetchError}
              <button onClick={retryIndoorData} disabled={isFetchingBuildings} css={css({ marginLeft: "0.5rem", border: 0, background: "transparent", color: "#b91c1c", textDecoration: "underline", cursor: "pointer", fontWeight: 600 })}>Retry</button>
            </div>
          )}
          <div css={css({ display: "flex", alignItems: "center", gap: "0.5rem" })}>
            <span css={css({ fontSize: "13px", color: "#5f6368", fontWeight: 500 })}>Area size:</span>
            {(["small", "medium", "large"] as const).map((s) => (
              <button
                key={s}
                onClick={() => { setBoxSize(s); mapRef.current?.snapToPreset(BOX_HALF_LAT[s]); }}
                css={css({
                  padding: "0.3rem 0.75rem",
                  borderRadius: "6px",
                  border: "1px solid",
                  fontSize: "13px",
                  cursor: "pointer",
                  transition: "0.15s",
                  borderColor: boxSize === s ? "#007bff" : "rgba(0,0,0,0.15)",
                  backgroundColor: boxSize === s ? "#007bff" : "transparent",
                  color: boxSize === s ? "#fff" : "#333",
                  fontWeight: boxSize === s ? 600 : 400,
                  "&:hover": {
                    borderColor: "#007bff",
                    color: boxSize === s ? "#fff" : "#007bff",
                  },
                })}
              >
                {s.charAt(0).toUpperCase() + s.slice(1)}
              </button>
            ))}
            <span css={css({ fontSize: "12px", color: "#9aa0a6", marginLeft: "0.25rem" })}>
              {boxSize === "small" ? "~¼ mi" : boxSize === "medium" ? "~1 mi" : "~4 mi"} per side
            </span>
          </div>
          <MapComponent
            ref={mapRef}
            onRemove={handleRemove}
            onDone={handleDone}
            externalBounds={externalBounds}
          />
        </Column>
      </FullscreenModal>

      <FullscreenModal isOpen={steps[step] == "processing"}>
        <Column gap="2rem">
          <div css={css({ display: "flex", alignItems: "center", gap: "0.85rem" })}>
            <Loader2 css={css({ color: "#0878e8", animation: `${spinAnimation} 1.1s linear infinite`, flex: "none" })} size={26} aria-hidden="true" />
            <Column gap="0.5rem">
              <Title>Generating 3D Map</Title>
              <div role="status" aria-live="polite"><Description>{buildStatus || "Preparing generation…"}</Description></div>
            </Column>
          </div>
          {hasFetchedBuildings && <Description>{buildings.length} building footprints processed</Description>}
          <div css={css({ width: "100%" })}>
            <div role="progressbar" aria-label="Map generation progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(buildProgress)} css={css({ position: "relative", background: "#e5e7eb", borderRadius: "100px", height: "8px", overflow: "hidden" })}>
              <div css={css({
              width: `${buildProgress}%`,
                height: "100%",
                background: "linear-gradient(90deg, #007bff, #0057cc)",
                borderRadius: "100px",
                transition: "width 0.25s ease",
              })} />
              {isFetchingBuildings && <div css={css({ position: "absolute", top: 0, bottom: 0, width: "28px", background: "linear-gradient(90deg, transparent, #ffffff88, transparent)", animation: `${indeterminateProgress} 1.8s ease-in-out infinite`, pointerEvents: "none" })} />}
            </div>
            <div css={css({ marginTop: "0.5rem", fontSize: "13px", color: "#9aa0a6", textAlign: "right" })}>
              {`${Math.round(buildProgress)}% · ${buildProgress < 45 ? "Fetching map data" : buildProgress < 70 ? "Generating buildings" : buildProgress < 100 ? "Finishing scene" : "Complete"}`}
            </div>
          </div>
          <Button isShow={isFetchingBuildings} onClick={() => requestControllerRef.current?.abort()}>
            Cancel generation
          </Button>
        </Column>
      </FullscreenModal>

      <PrevButton isShow={step !== 0 && step !== 2 && !isFetchingBuildings} onClick={handleClickPrevStep}>
        <ChevronLeft css={IconSize} /> Prev Step
      </PrevButton>

      <NextButton
        isShow={step === 0}
        disabled={isNextButtonDisabled}
        onClick={handleClickNextStep}
      >
        Generate <ChevronRight css={IconSize} />
      </NextButton>

      <NextButton
        isShow={step == 2}
        onClick={handleClickExport}
        style={step === 2 ? { left: "1.25rem", right: "auto" } : undefined}
      >
        Export GLB <Download css={IconSize} />
      </NextButton>

      <Modal isOpen={isWarnModal} onClose={() => setIsWarnModal(false)}>
        <Column gap="0.5rem">
          <Title>The area is too big </Title>
          <Description>Do you want to proceed?</Description>
          <Button
            isShow={true}
            disabled={isNextButtonDisabled}
            onClick={() => {
              setIsWarnModal(false);
              generate();
            }}
          >
            Generate Anyway <ChevronRight css={IconSize} />
          </Button>
        </Column>
      </Modal>

      <Modal isOpen={isExportModal} onClose={() => setIsExportModal(false)}>
        <Column gap="0.5rem">
          <Title>Export</Title>

          <label css={css({ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "13px", color: "#374151", cursor: "pointer", userSelect: "none" })}>
            <input
              type="checkbox"
              checked={includeGroundPlane}
              onChange={(e) => setIncludeGroundPlane(e.target.checked)}
              css={css({ width: "14px", height: "14px", cursor: "pointer", accentColor: "#007bff" })}
            />
            Include ground plane
          </label>

          <Row gap="0.5rem">
            <Button isShow={true} onClick={exportFile}>
              GLB Download <Download css={IconSize} />
            </Button>

            {/* {isFleetLogin ? (
              <Button isShow={true} onClick={loadFleetSpace}>
                Fleet Interlock
              </Button>
            ) : (
              <Button
                isShow={true}
                onClick={() => window.open("https://fleet.im/auth")}
              >
                Fleet Login
              </Button>
            )} */}
          </Row>
        </Column>
      </Modal>

      <Modal isOpen={isFleetModal} onClose={() => setIsFleetModal(false)}>
        <Column gap="0.5rem">
          <Title>Select Fleet Space</Title>
          {spaceList.map((item, index) => (
            <Button isShow={true} onClick={() => putGlbOnFleetSpace(item.id)}>
              {item.title}
            </Button>
          ))}
        </Column>
      </Modal>

      <Space
        inspectorOpen={inspectorOpen}
        onInspectorOpenChange={setInspectorOpen}
        indoorDataStatus={indoorDataStatus}
        indoorDataError={fetchError}
        onIndoorDataRetry={retryIndoorData}
        cameraView={cameraView}
        onCameraViewChange={setCameraView}
      />
    </div>
  );
}

export default App;
