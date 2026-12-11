import {
  buildingIdentityCacheKey,
  createBuildingInfoProvider,
  readBuildingInfoConfig,
  validateBuildingIdentity,
  validateBuildingInformation,
  type BuildingInfoProvider,
} from "./buildingInfoProvider.ts";

type ApiRequest = { method?: string; body?: unknown };
type ApiResponse = {
  status: (code: number) => ApiResponse;
  setHeader: (name: string, value: string) => void;
  send: (body: string) => void;
};
type CacheEntry = { expiresAt: number; information: NonNullable<ReturnType<typeof validateBuildingInformation>> };
type ProviderResolver = (config: ReturnType<typeof readBuildingInfoConfig>) => BuildingInfoProvider | null;

const CACHE_TTL_MS = 30 * 60_000;
const CACHE_MAX_ENTRIES = 500;

function sendJson(res: ApiResponse, status: number, body: Record<string, unknown>) {
  res.status(status);
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.send(JSON.stringify(body));
}

export function createBuildingInfoHandler(
  resolveProvider: ProviderResolver = (config) => createBuildingInfoProvider(config),
  cache = new Map<string, CacheEntry>()
) {
  return async function buildingInfo(req: ApiRequest, res: ApiResponse) {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return sendJson(res, 405, { status: "error", message: "Use POST to look up a building." });
    }

    const body = typeof req.body === "string" ? (() => {
      try { return JSON.parse(req.body); } catch { return null; }
    })() : req.body;
    const identity = validateBuildingIdentity(body && typeof body === "object" ? (body as { identity?: unknown }).identity : null);
    if (!identity) return sendJson(res, 400, { status: "error", message: "A valid OSM building identity is required." });

    const config = readBuildingInfoConfig(process.env);
    if (!config.enabled) return sendJson(res, 200, { status: "disabled", information: null, message: "External building information is disabled." });

    const key = buildingIdentityCacheKey(identity);
    const cached = cache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return sendJson(res, 200, { status: "loaded", information: cached.information, cached: true });
    }
    if (cached) cache.delete(key);

    const provider = resolveProvider(config);
    if (!provider) {
      return sendJson(res, 200, {
        status: "unavailable",
        information: null,
        message: config.apiUrl
          ? "A provider adapter is not available for the configured API. Add its documented adapter on the server."
          : "No building information provider is configured. OSM-sourced information is shown instead.",
      });
    }

    try {
      const information = validateBuildingInformation(await provider.getBuildingInformation(identity));
      if (!information) return sendJson(res, 200, { status: "unavailable", information: null, message: "The provider has no additional information for this building." });
      information.source ||= provider.name;
      if (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value!);
      cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, information });
      return sendJson(res, 200, { status: "loaded", information, source: provider.name, cached: false });
    } catch {
      return sendJson(res, 502, { status: "error", information: null, message: "The building information provider could not be reached. OSM-sourced information remains available." });
    }
  };
}

export default createBuildingInfoHandler();
