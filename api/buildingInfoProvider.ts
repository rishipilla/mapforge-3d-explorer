/**
 * Provider-neutral backend boundary for building information.
 *
 * MapForge intentionally ships without a vendor adapter because no provider or
 * response documentation is configured in this checkout. Add a documented
 * provider here and normalize its documented response to BuildingInformation;
 * the route and Building Inspector do not need to change.
 */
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

export interface BuildingInfoProvider {
  readonly name: string;
  getBuildingInformation(identity: BuildingIdentity): Promise<BuildingInformation | null>;
}

export type BuildingInfoConfig = {
  enabled: boolean;
  apiUrl?: string;
  apiKey?: string;
};

export function readBuildingInfoConfig(env: Record<string, string | undefined>): BuildingInfoConfig {
  const enabled = env.BUILDING_INFO_API_ENABLED?.trim().toLowerCase() !== "false";
  return {
    enabled,
    apiUrl: env.BUILDING_INFO_API_URL?.trim() || undefined,
    apiKey: env.BUILDING_INFO_API_KEY || undefined,
  };
}

/** Return a provider only after a documented vendor adapter is registered. */
export function createBuildingInfoProvider(
  _config: BuildingInfoConfig,
  adapter?: BuildingInfoProvider
): BuildingInfoProvider | null {
  return adapter ?? null;
}

export function validateBuildingIdentity(value: unknown): BuildingIdentity | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<BuildingIdentity>;
  if (
    (candidate.osmType !== "way" && candidate.osmType !== "relation") ||
    !Number.isSafeInteger(candidate.osmId) || Number(candidate.osmId) <= 0 ||
    typeof candidate.latitude !== "number" || !Number.isFinite(candidate.latitude) || Math.abs(candidate.latitude) > 90 ||
    typeof candidate.longitude !== "number" || !Number.isFinite(candidate.longitude) || Math.abs(candidate.longitude) > 180 ||
    !candidate.metadata || typeof candidate.metadata !== "object" || Array.isArray(candidate.metadata)
  ) return null;

  const metadata = Object.fromEntries(Object.entries(candidate.metadata)
    .filter(([key, val]) => typeof key === "string" && typeof val === "string")
    .slice(0, 80)
    .map(([key, val]) => [key.slice(0, 80), String(val).slice(0, 500)]));
  return {
    osmType: candidate.osmType,
    osmId: Number(candidate.osmId),
    latitude: candidate.latitude,
    longitude: candidate.longitude,
    address: typeof candidate.address === "string" ? candidate.address.slice(0, 500) : undefined,
    metadata,
  };
}

export function validateBuildingInformation(value: unknown): BuildingInformation | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  const text = (key: string, maxLength: number) =>
    typeof candidate[key] === "string" ? (candidate[key] as string).trim().slice(0, maxLength) || undefined : undefined;
  const finiteNumber = (key: string, max: number) => {
    const value = candidate[key];
    return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max ? value : undefined;
  };
  const externalUrl = text("externalUrl", 2048);
  const safeExternalUrl = (() => {
    if (!externalUrl) return undefined;
    try {
      const parsed = new URL(externalUrl);
      return parsed.protocol === "https:" ? parsed.toString() : undefined;
    } catch { return undefined; }
  })();
  const result: BuildingInformation = {
    name: text("name", 300),
    address: text("address", 500),
    buildingType: text("buildingType", 120),
    heightMeters: finiteNumber("heightMeters", 100_000),
    floorCount: finiteNumber("floorCount", 10_000),
    description: text("description", 4_000),
    source: text("source", 300),
    externalUrl: safeExternalUrl,
  };
  return Object.values(result).some((item) => item !== undefined) ? result : null;
}

export function buildingIdentityCacheKey(identity: BuildingIdentity): string {
  return `${identity.osmType}/${identity.osmId}`;
}
