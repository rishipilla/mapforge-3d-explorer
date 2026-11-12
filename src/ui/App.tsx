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
import { useActionStore } from "@/state/exportStore";
import { Modal } from "@/components/modal/Modal";
import { TopNav } from "@/components/nav/TopNav";
import { getCookie } from "@/utils/cookie";
import { Row } from "@/components/flex/Row";
import instanceFleet from "@/api/axios";
import { createOverpassClient } from "@/services/overpassClient";
import { createGenerationWorkflow } from "@/services/generationWorkflow";
import {
  createOptionalLayerLoader,
  parseOptionalLayers,
} from "@/services/optionalOverpassLayers";
import { validateOverpassBounds } from "@/services/overpassBounds";
import { buildBuildingWaysQuery, parseBuildingWays } from "@/services/buildingOverpass";
import { searchNominatim } from "@/services/locationSearch";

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

const BOX_HALF_LAT: Record<"small" | "medium" | "large", number> = {
  small: 0.0018,
  medium: 0.0072,
  large: 0.029,
};

function App() {
  const [isNextButtonDisabled, setIsNextButtonDisabled] = useState(true);
  const [areaData, setAreaData] = useState<L.LatLng[]>([]);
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
  const [selectedPlace, setSelectedPlace] = useState<{
    name: string;
    lat: number;
    lon: number;
  } | null>(null);
  const [externalBounds, setExternalBounds] = useState<L.LatLngBounds | null>(null);
  const [boxSize, setBoxSize] = useState<"small" | "medium" | "large">("small");
  const [buildStatus, setBuildStatus] = useState("");
  const [generationPhase, setGenerationPhase] = useState<
    "idle" | "buildings" | "processing" | "optional" | "complete"
  >("idle");
  const [fetchError, setFetchError] = useState("");
  const mapRef = useRef<MapComponentRef>(null);
  const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const requestControllerRef = useRef<AbortController | null>(null);
  const searchControllerRef = useRef<AbortController | null>(null);
  const pendingPlaceSearchRef = useRef(false);
  const requestInFlightRef = useRef(false);
  const generationWorkflowRef = useRef(createGenerationWorkflow());
  const overpassClientRef = useRef(createOverpassClient());
  const optionalLayerLoaderRef = useRef(
    createOptionalLayerLoader((query, signal) =>
      overpassClientRef.current.request(query, signal),
    ),
  );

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
    if (areaData.length < 2) return false;
    const a = areaData[0].lat - areaData[1].lat;
    const b = areaData[0].lng - areaData[1].lng;
    return Math.abs(a) > 0.2 || Math.abs(b) > 0.2;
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
    if (generationWorkflowRef.current.isRunning || requestInFlightRef.current) return;
    requestControllerRef.current?.abort();
    setFetchError("");
    setAreaData(data);
    setCenter(data);
    if (pendingPlaceSearchRef.current) {
      pendingPlaceSearchRef.current = false;
    } else {
      setSelectedPlace(null);
    }
    setIsNextButtonDisabled(false);
    setBuildings([]);
    setHasFetchedBuildings(false);
    appendAreas([]);
    setRoads([]);
    setParks([]);
    setWaterPolygons([]);
    setRivers([]);
    setStreams([]);
    setForests([]);
    setRailways([]);
    setIndoorFeatures([]);
    setIndoorDataStatus("idle");
  };

  const handleRemove = () => {
    if (generationWorkflowRef.current.isRunning || requestInFlightRef.current) return;
    requestControllerRef.current?.abort();
    setAreaData([]);
    setIsNextButtonDisabled(true);
    setBuildings([]);
    setHasFetchedBuildings(false);
    appendAreas([]);
    setRoads([]);
    setParks([]);
    setWaterPolygons([]);
    setRivers([]);
    setStreams([]);
    setForests([]);
    setRailways([]);
    setIndoorFeatures([]);
    setIndoorDataStatus("idle");
    setSelectedPlace(null);
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) return;
    searchControllerRef.current?.abort();
    const controller = new AbortController();
    searchControllerRef.current = controller;
    setIsSearching(true);
    setSearchError("");
    setSelectedPlace(null);
    try {
      const place = await searchNominatim(searchQuery.trim(), controller.signal);
      const bounds = buildBoundsFromCenter(place.lat, place.lon, boxSize);
      setSelectedPlace(place);
      pendingPlaceSearchRef.current = true;
      setExternalBounds(bounds);
    } catch (error) {
      if (!controller.signal.aborted) {
        setSearchError(error instanceof Error ? error.message : "Location search failed. Please try again.");
      }
    } finally {
      if (searchControllerRef.current === controller) {
        searchControllerRef.current = null;
        setIsSearching(false);
      }
    }
  };

  const applyOptionalLayerResults = (
    result: Awaited<ReturnType<typeof optionalLayerLoaderRef.current.load>>,
  ) => {
    const parsed = parseOptionalLayers(result.responses);
    setRoads(parsed.roads);
    setParks(parsed.parks);
    setWaterPolygons(parsed.waterPolygons);
    setRivers(parsed.rivers);
    setStreams(parsed.streams);
    setForests(parsed.forests);
    setRailways(parsed.railways);
    setIndoorFeatures(parsed.indoorFeatures);
    if (parsed.buildingRelations.length > 0) {
      const existing = useAreaStore.getState().areas as Building[];
      const existingIds = new Set(existing.map((building) => String(building.id)));
      const newRelations = parsed.buildingRelations
        .filter((building) => !existingIds.has(building.id))
        .map((building) => ({
          id: building.id,
          tags: building.tags,
          geometry: building.geometry,
        }));
      if (newRelations.length > 0) {
        const mergedBuildings = [...existing, ...newRelations];
        setBuildings(mergedBuildings);
        appendAreas(mergedBuildings);
      }
    }

    if (result.failedLayers.length > 0) {
      for (const layer of result.failedLayers) {
        console.warn(`Optional ${layer} map layer failed to load:`, result.errors[layer]);
      }
      setFetchError("Buildings are ready, but some optional map layers could not be loaded. Retry map data to try again.");
      setIndoorDataStatus("error");
    } else {
      setFetchError("");
      setIndoorDataStatus("loaded");
    }
  };

  const requestBuildings = async (): Promise<boolean> => {
    if (areaData.length < 2) {
      setFetchError("Select a map area before generating buildings.");
      return false;
    }
    const south = Math.min(areaData[0].lat, areaData[1].lat);
    const west = Math.min(areaData[0].lng, areaData[1].lng);
    const north = Math.max(areaData[0].lat, areaData[1].lat);
    const east = Math.max(areaData[0].lng, areaData[1].lng);
    const validation = validateOverpassBounds({ south, west, north, east });
    if (validation.valid === false) {
      setFetchError(validation.error);
      setGenerationPhase("idle");
      setBuildStatus("");
      return false;
    }
    if (requestInFlightRef.current) return false;
    requestInFlightRef.current = true;
    let buildingsLoaded = false;
    const controller = new AbortController();
    requestControllerRef.current = controller;
    setIsFetchingBuildings(true);
    setIndoorDataStatus("idle");
    setFetchError("");
    setGenerationPhase("buildings");
    setBuildStatus("Loading buildings from OpenStreetMap...");
    setRoads([]);
    setIndoorFeatures([]);
    setParks([]);
    setWaterPolygons([]);
    setRivers([]);
    setStreams([]);
    setForests([]);
    setRailways([]);

    try {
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

    const bbox = validation.bbox;
      const query = buildBuildingWaysQuery(bbox);
      const data = await overpassClientRef.current.request(query, controller.signal);
      setGenerationPhase("processing");
      setBuildStatus("Processing building footprints...");

      const blds = parseBuildingWays(data.elements);

      if (controller.signal.aborted) return false;
      if (blds.length === 0) {
        throw new Error("No building footprints were found in this area. Select a nearby area or adjust the selection and retry.");
      }
      setGenerationPhase("processing");
      setBuildStatus(`Fetched ${blds.length} building footprints.`);
      setBuildings(blds);
      appendAreas(blds);
      setHasFetchedBuildings(true);
      buildingsLoaded = true;
      setStep(2);

      setBuildStatus("Loading optional map layers...");
      setGenerationPhase("optional");
      setIndoorDataStatus("loading");
      const optionalResults = await optionalLayerLoaderRef.current.load(validation.bbox, controller.signal);
      applyOptionalLayerResults(optionalResults);
      if (controller.signal.aborted) {
        setGenerationPhase("complete");
        setBuildStatus("Buildings ready; optional layer loading canceled");
        return true;
      }

      setGenerationPhase("complete");
      setBuildStatus(optionalResults.failedLayers.length > 0
        ? "Buildings ready; some optional layers are unavailable"
        : "Buildings ready");
      return true;
    } catch (error) {
      clearInterval(progressIntervalRef.current!);
      progressIntervalRef.current = null;
      if (controller.signal.aborted) {
        setBuildStatus("");
        setGenerationPhase("idle");
        setIndoorDataStatus("idle");
        return false;
      }
      const msg = error instanceof Error ? error.message : "Unknown error";
      setFetchError(`Failed to fetch map data: ${msg}`);
      setIndoorDataStatus("idle");
      setBuildStatus("");
      setGenerationPhase("idle");
      return false;
    } finally {
      clearInterval(progressIntervalRef.current!);
      progressIntervalRef.current = null;
      requestInFlightRef.current = false;
      if (requestControllerRef.current === controller) requestControllerRef.current = null;
      setIsFetchingBuildings(false);
      if (controller.signal.aborted) {
        if (buildingsLoaded) {
          setBuildStatus("Buildings ready; optional layer loading canceled");
          setGenerationPhase("complete");
        } else {
          setBuildStatus("");
          setGenerationPhase("idle");
        }
      }
    }
  };

  const runGeneration = async (returnStep: number) => {
    return generationWorkflowRef.current.run(requestBuildings, setStep, returnStep);
  };

  const generate = () => runGeneration(0);

  const retryIndoorData = async () => {
    if (
      requestInFlightRef.current ||
      !hasFetchedBuildings ||
      !optionalLayerLoaderRef.current.hasFailures
    ) return;

    requestInFlightRef.current = true;
    const controller = new AbortController();
    requestControllerRef.current = controller;
    setIsFetchingBuildings(true);
    setFetchError("");
    setIndoorDataStatus("loading");
    setGenerationPhase("optional");
    setBuildStatus("Loading optional map layers...");
    setStep(1);

    try {
      const result = await optionalLayerLoaderRef.current.retry(controller.signal);
      applyOptionalLayerResults(result);
      setGenerationPhase("complete");
      setBuildStatus(result.failedLayers.length > 0
        ? "Buildings ready; some optional layers are unavailable"
        : "Buildings ready");
    } catch (error) {
      console.error("Optional map layer retry failed:", error);
      setFetchError("Buildings are ready, but optional map layers could not be loaded. Retry map data to try again.");
      setIndoorDataStatus("error");
      setGenerationPhase("complete");
      setBuildStatus("Buildings ready; some optional layers are unavailable");
    } finally {
      requestInFlightRef.current = false;
      if (requestControllerRef.current === controller) requestControllerRef.current = null;
      setIsFetchingBuildings(false);
      setStep(2);
      if (controller.signal.aborted) {
        setIndoorDataStatus("error");
        setFetchError("Optional map layer loading was canceled. Retry map data to try again.");
        setGenerationPhase("complete");
        setBuildStatus("Buildings ready; optional layer loading canceled");
      }
    }
  };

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
      searchControllerRef.current?.abort();
      if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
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
      {fetchError && step === 2 && (
        <div role="status" css={css({ position: "absolute", zIndex: 10000, top: "4.5rem", left: "50%", transform: "translateX(-50%)", padding: "0.65rem 0.9rem", borderRadius: 8, background: "#fff7ed", color: "#9a3412", border: "1px solid #fed7aa", boxShadow: "0 4px 16px rgba(0,0,0,.18)" })}>
          {fetchError}
          {hasFetchedBuildings && optionalLayerLoaderRef.current.hasFailures && (
            <button onClick={retryIndoorData} css={css({ marginLeft: "0.75rem", border: 0, background: "transparent", color: "inherit", textDecoration: "underline", cursor: "pointer", fontWeight: 600 })}>Retry optional layers</button>
          )}
          <button onClick={() => setFetchError("")} css={css({ marginLeft: "0.75rem", border: 0, background: "transparent", color: "inherit", textDecoration: "underline", cursor: "pointer" })}>Dismiss</button>
        </div>
      )}
      {step === 2 && isFetchingBuildings && (
        <div role="status" css={css({
          position: "absolute",
          zIndex: 10000,
          top: "4.5rem",
          left: "50%",
          transform: "translateX(-50%)",
          display: "flex",
          alignItems: "center",
          gap: "0.75rem",
          padding: "0.65rem 0.9rem",
          borderRadius: 8,
          background: "#fff",
          color: "#1f2937",
          boxShadow: "0 4px 16px rgba(0,0,0,.18)",
        })}>
          <div>
            <div>{buildStatus}</div>
            <div css={css({ fontSize: "12px", color: "#6b7280" })}>
              {buildings.length} building footprints fetched
              {generationPhase === "optional" ? " · Buildings remain available" : ""}
            </div>
          </div>
          <Button isShow={true} onClick={() => requestControllerRef.current?.abort()}>
            Cancel
          </Button>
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
          {selectedPlace && (
            <div role="status" css={css({
              color: "#166534",
              fontSize: "12px",
              padding: "0.5rem 0.75rem",
              background: "#f0fdf4",
              border: "1px solid #bbf7d0",
              borderRadius: "8px",
            })}>
              {selectedPlace.name} ({selectedPlace.lat.toFixed(5)}, {selectedPlace.lon.toFixed(5)})
            </div>
          )}
          {fetchError && (
            <div css={css({ color: "#ef4444", fontSize: "13px", padding: "0.5rem 0.75rem", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: "8px" })}>
              {fetchError}
              <button onClick={hasFetchedBuildings ? retryIndoorData : generate} disabled={isFetchingBuildings} css={css({ marginLeft: "0.5rem", border: 0, background: "transparent", color: "#b91c1c", textDecoration: "underline", cursor: "pointer", fontWeight: 600 })}>Retry</button>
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
          <Column gap="0.5rem">
            <Title>Generating 3D Map</Title>
            <Description>{buildStatus}</Description>
          </Column>
          <Description>{buildings.length} building footprints fetched</Description>
          <div css={css({ width: "100%" })}>
            <div css={css({ background: "#e5e7eb", borderRadius: "100px", height: "8px", overflow: "hidden" })}>
              <div css={css({
                width: generationPhase === "complete" ? "100%" : "30%",
                height: "100%",
                background: "linear-gradient(90deg, #007bff, #0057cc)",
                borderRadius: "100px",
                transition: "width 0.25s ease",
                animation: generationPhase === "complete"
                  ? "none"
                  : `${indeterminateProgress} 1.2s ease-in-out infinite`,
              })} />
            </div>
            <div css={css({ marginTop: "0.5rem", fontSize: "13px", color: "#9aa0a6", textAlign: "right" })}>
              {generationPhase === "optional"
                ? "Loading optional layers"
                : generationPhase === "buildings"
                  ? "Fetching buildings"
                  : generationPhase === "processing"
                    ? "Processing buildings"
                    : generationPhase === "complete"
                      ? "Complete"
                      : "Preparing"}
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
