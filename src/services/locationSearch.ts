export type NominatimPlace = {
  name: string;
  lat: number;
  lon: number;
};

export async function searchNominatim(
  query: string,
  signal: AbortSignal,
  fetcher: typeof fetch = (...args) => fetch(...args),
): Promise<NominatimPlace> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", "1");
  const response = await fetcher(url, {
    headers: { "Accept-Language": "en" },
    signal,
  });
  if (!response.ok) {
    throw new Error(`Location search returned HTTP ${response.status}.`);
  }
  const results: unknown = await response.json();
  if (!Array.isArray(results) || results.length === 0) {
    throw new Error("No matching place was found. Try adding a state or country.");
  }

  const result = results[0] as {
    lat?: unknown;
    lon?: unknown;
    display_name?: unknown;
  };
  const lat = typeof result.lat === "string" ? Number(result.lat) : NaN;
  const lon = typeof result.lon === "string" ? Number(result.lon) : NaN;
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -85 ||
    lat > 85 ||
    lon < -180 ||
    lon > 180 ||
    typeof result.display_name !== "string"
  ) {
    throw new Error("The location service returned invalid coordinates. Try another search.");
  }

  return { name: result.display_name, lat, lon };
}
