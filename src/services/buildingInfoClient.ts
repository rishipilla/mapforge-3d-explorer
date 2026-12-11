export type BuildingIdentity = {
  osmType: "way" | "relation";
  osmId: number;
  latitude: number;
  longitude: number;
  address?: string;
  metadata: Record<string, string>;
};

export type BuildingInformation = {
  name?: string;
  address?: string;
  buildingType?: string;
  heightMeters?: number;
  floorCount?: number;
  description?: string;
  source?: string;
  externalUrl?: string;
};

export type BuildingInfoResult = {
  status: "loaded" | "disabled" | "unavailable" | "error";
  information: BuildingInformation | null;
  message?: string;
  cached?: boolean;
};

const CACHE_TTL_MS = 5 * 60_000;
const resultCache = new Map<string, { result: BuildingInfoResult; expiresAt: number }>();
const inFlight = new Map<string, Promise<BuildingInfoResult>>();

export function buildingIdentityKey(identity: Pick<BuildingIdentity, "osmType" | "osmId">) {
  return `${identity.osmType}/${identity.osmId}`;
}

export async function fetchBuildingInformation(
  identity: BuildingIdentity,
  signal?: AbortSignal,
  forceRefresh = false
): Promise<BuildingInfoResult> {
  const key = buildingIdentityKey(identity);
  if (forceRefresh) resultCache.delete(key);
  const cached = resultCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.result;
  if (cached) resultCache.delete(key);

  const pending = inFlight.get(key);
  if (pending) return pending;

  const request = fetch("/api/building-info", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity }),
    signal,
  }).then(async (response) => {
    const body = await response.json().catch(() => null) as BuildingInfoResult | null;
    if (!body || !["loaded", "disabled", "unavailable", "error"].includes(body.status)) {
      throw new Error("The building information service returned an invalid response.");
    }
    if (!response.ok) return { ...body, status: "error" as const, message: body.message || `Building information request failed (${response.status}).` };
    const result = {
      ...body,
      information: body.information && typeof body.information === "object" ? body.information : null,
    };
    resultCache.set(key, { result, expiresAt: Date.now() + CACHE_TTL_MS });
    return result;
  }).catch((error: unknown) => {
    if (signal?.aborted) throw error;
    return {
      status: "error" as const,
      information: null,
      message: error instanceof Error ? error.message : "Building information could not be loaded.",
    };
  }).finally(() => {
    if (inFlight.get(key) === request) inFlight.delete(key);
  });
  inFlight.set(key, request);
  return request;
}
