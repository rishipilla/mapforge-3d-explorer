import type { IndoorFeature, PolygonRing, PolylineElem } from "../state/areaStore";
import type { OverpassResponse } from "./overpassClient";

export type OptionalLayer =
  | "roads"
  | "greenSpaces"
  | "water"
  | "waterways"
  | "forests"
  | "railways"
  | "indoor"
  | "buildingRelations";

export type OptionalLayerResults = {
  responses: Partial<Record<OptionalLayer, OverpassResponse>>;
  failedLayers: OptionalLayer[];
  errors: Partial<Record<OptionalLayer, Error>>;
};

export type ParsedOptionalLayers = {
  roads: PolylineElem[];
  buildingRelations: RelationBuilding[];
  indoorFeatures: IndoorFeature[];
  parks: PolygonRing[];
  waterPolygons: PolygonRing[];
  rivers: PolylineElem[];
  streams: PolylineElem[];
  forests: PolygonRing[];
  railways: PolylineElem[];
};

export type RelationBuilding = {
  id: string;
  tags: Record<string, string>;
  geometry: Array<{ lat: number; lng: number }>;
};

export type OptionalLayerRequest = (
  query: string,
  signal: AbortSignal,
) => Promise<OverpassResponse>;

function getOptionalQuery(layer: OptionalLayer, bbox: string): string {
  switch (layer) {
    case "roads":
      return `[out:json][timeout:12];way["highway"](${bbox});out tags geom;`;
    case "greenSpaces":
      return `[out:json][timeout:12];(nwr["leisure"="park"](${bbox});way["landuse"~"^(grass|meadow)$"](${bbox});way["natural"="grassland"](${bbox}););out tags geom;`;
    case "water":
      return `[out:json][timeout:12];nwr["natural"="water"](${bbox});out tags geom;`;
    case "waterways":
      return `[out:json][timeout:12];way["waterway"~"^(river|stream|canal)$"](${bbox});out tags geom;`;
    case "forests":
      return `[out:json][timeout:12];(nwr["natural"="wood"](${bbox});nwr["landuse"="forest"](${bbox}););out tags geom;`;
    case "railways":
      return `[out:json][timeout:12];way["railway"="rail"](${bbox});out tags geom;`;
    case "indoor":
      return `[out:json][timeout:12];(nwr["indoor"~"^(room|corridor|wall|door|window|ceiling|level)$"](${bbox});nwr["level"](${bbox});nwr["entrance"](${bbox});nwr["door"](${bbox});nwr["window"](${bbox});nwr["building:part"](${bbox}););out tags geom;`;
    case "buildingRelations":
      return `[out:json][timeout:12];relation["building"](${bbox});out tags geom;`;
  }
}

export function createOptionalLayerLoader(request: OptionalLayerRequest) {
  const allLayers: OptionalLayer[] = [
    "roads",
    "greenSpaces",
    "water",
    "waterways",
    "forests",
    "railways",
    "indoor",
    "buildingRelations",
  ];
  let bbox: string | null = null;
  let responses: OptionalLayerResults["responses"] = {};
  let errors: OptionalLayerResults["errors"] = {};
  let failedLayers = new Set<OptionalLayer>();
  let active: Promise<OptionalLayerResults> | null = null;
  let activeController: AbortController | null = null;
  let generation = 0;
  let loading = false;

  const snapshot = (): OptionalLayerResults => ({
    responses: { ...responses },
    failedLayers: [...failedLayers],
    errors: { ...errors },
  });

  const execute = (
    layers: OptionalLayer[],
    signal: AbortSignal,
    currentGeneration: number,
  ): Promise<OptionalLayerResults> => {
    if (active) return active;

    const operationController = new AbortController();
    const abortOperation = () => operationController.abort();
    if (signal.aborted) abortOperation();
    else signal.addEventListener("abort", abortOperation, { once: true });
    activeController = operationController;
    loading = true;
    const operation = (async () => {
      let nextLayer = 0;
      const worker = async () => {
        while (nextLayer < layers.length && !operationController.signal.aborted) {
          const layer = layers[nextLayer++];
          try {
            const result = await request(getOptionalQuery(layer, bbox!), operationController.signal);
            if (generation === currentGeneration && !operationController.signal.aborted) {
              responses[layer] = result;
              failedLayers.delete(layer);
              delete errors[layer];
            }
          } catch (error) {
            if (generation === currentGeneration) {
              failedLayers.add(layer);
              errors[layer] = error instanceof Error ? error : new Error(String(error));
            }
          }
        }
      };
      await Promise.all([worker(), worker()]);
      return snapshot();
    })().finally(() => {
      signal.removeEventListener("abort", abortOperation);
      if (generation === currentGeneration) loading = false;
      if (active === operation) active = null;
      if (activeController === operationController) activeController = null;
    });

    active = operation;
    return operation;
  };

  return {
    get isLoading() {
      return loading;
    },
    get hasFailures() {
      return failedLayers.size > 0;
    },
    load(selectedBbox: string, signal: AbortSignal): Promise<OptionalLayerResults> {
      activeController?.abort();
      active = null;
      activeController = null;
      generation += 1;
      bbox = selectedBbox;
      responses = {};
      errors = {};
      failedLayers = new Set(allLayers);
      active = null;
      return execute(allLayers, signal, generation);
    },
    retry(signal: AbortSignal): Promise<OptionalLayerResults> {
      if (active) return active;
      if (bbox === null || failedLayers.size === 0) return Promise.resolve(snapshot());
      return execute([...failedLayers], signal, generation);
    },
  };
}

function toPolygonRings(elements: any[]): PolygonRing[] {
  const rings: PolygonRing[] = [];
  for (const element of elements) {
    let geometries: any[][] = [];
    if (element.type === "way" && element.geometry?.length >= 3) {
      geometries = [element.geometry];
    } else if (element.type === "relation" && Array.isArray(element.members)) {
      geometries = element.members
        .filter((member: any) => member.role === "outer" && member.geometry?.length >= 3)
        .map((member: any) => member.geometry);
    }
    geometries.forEach((geometry, index) => {
      rings.push({
        key: `${element.id}-${index}`,
        ring: geometry.map((point: any) => ({ lat: point.lat, lon: point.lon })),
        tags: element.tags ?? {},
      });
    });
  }
  return rings;
}

export function parseIndoorFeatures(elements: any[]): IndoorFeature[] {
  return elements.flatMap((element: any) => {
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
}

export function parseOptionalLayers(
  responses: Partial<Record<OptionalLayer, OverpassResponse>>,
): ParsedOptionalLayers {
  const elements = (layer: OptionalLayer) => responses[layer]?.elements ?? [];
  const toPolylines = (items: any[]): PolylineElem[] => items
    .filter((element: any) => element.geometry?.length >= 2)
    .map((element: any) => ({
      id: element.id,
      tags: element.tags,
      geometry: element.geometry.map((point: any) => ({ lat: point.lat, lon: point.lon })),
    }));

  return {
    roads: toPolylines(elements("roads")),
    buildingRelations: elements("buildingRelations").flatMap((element: any) =>
      (element.members ?? [])
        .filter((member: any) =>
          member.role === "outer" &&
          member.geometry?.length >= 4 &&
          member.geometry[0].lat === member.geometry[member.geometry.length - 1].lat &&
          member.geometry[0].lon === member.geometry[member.geometry.length - 1].lon,
        )
        .map((member: any, index: number) => ({
          id: `${element.id}-${index}`,
          tags: element.tags ?? {},
          geometry: member.geometry.map((point: any) => ({ lat: point.lat, lng: point.lon })),
        })),
    ),
    indoorFeatures: parseIndoorFeatures(elements("indoor")),
    parks: toPolygonRings(elements("greenSpaces").filter(
      (element: any) =>
        element.tags?.leisure === "park" ||
        element.tags?.landuse === "grass" ||
        element.tags?.landuse === "meadow" ||
        element.tags?.natural === "grassland",
    )),
    waterPolygons: toPolygonRings(elements("water")),
    rivers: toPolylines(elements("waterways").filter(
      (element: any) => element.tags?.waterway === "river" || element.tags?.waterway === "canal",
    )),
    streams: toPolylines(elements("waterways").filter(
      (element: any) => element.tags?.waterway === "stream",
    )),
    forests: toPolygonRings(elements("forests")),
    railways: toPolylines(elements("railways")),
  };
}
