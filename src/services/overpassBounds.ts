export type GeographicBounds = {
  south: number;
  west: number;
  north: number;
  east: number;
};

const MAX_BOUNDS_SIDE_KM = 10;
const MAX_BOUNDS_AREA_KM2 = 50;

export function validateOverpassBounds(
  bounds: GeographicBounds,
): { valid: true; bbox: string } | { valid: false; error: string } {
  const { south, west, north, east } = bounds;
  if (
    ![south, west, north, east].every(Number.isFinite) ||
    south < -85 ||
    north > 85 ||
    west < -180 ||
    east > 180 ||
    south >= north ||
    west >= east
  ) {
    return {
      valid: false,
      error: "The selected map area has invalid coordinates. Adjust the selection and try again.",
    };
  }

  const midpointLat = ((south + north) / 2 * Math.PI) / 180;
  const heightKm = (north - south) * 111.32;
  const widthKm = (east - west) * 111.32 * Math.cos(midpointLat);
  if (
    widthKm > MAX_BOUNDS_SIDE_KM ||
    heightKm > MAX_BOUNDS_SIDE_KM ||
    widthKm * heightKm > MAX_BOUNDS_AREA_KM2
  ) {
    return {
      valid: false,
      error: "The selected map area is too large for reliable Overpass loading. Select a smaller area and retry.",
    };
  }

  return {
    valid: true,
    bbox: `${south},${west},${north},${east}`,
  };
}
