export const FLOOR_SEPARATION_MIN = 0.25;
export const FLOOR_SEPARATION_DEFAULT = 1;
export const FLOOR_SEPARATION_MAX = 2;

/** Additional vertical offset from the assembled position, scaled per floor height. */
export function getFloorBaseY(
  floorLevel: number,
  floorIndex: number,
  floorHeight: number,
  separationRatio: number,
  exploded: boolean
): number {
  const ratio = Math.max(FLOOR_SEPARATION_MIN, Math.min(FLOOR_SEPARATION_MAX, separationRatio));
  return floorLevel * floorHeight + (exploded ? floorIndex * floorHeight * ratio : 0);
}

export function getExplodedRoofOffset(floorCount: number, floorHeight: number, separationRatio: number): number {
  const ratio = Math.max(FLOOR_SEPARATION_MIN, Math.min(FLOOR_SEPARATION_MAX, separationRatio));
  return Math.max(0, floorCount - 1) * floorHeight * ratio;
}
