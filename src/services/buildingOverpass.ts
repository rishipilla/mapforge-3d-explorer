import type { Building } from "../components/map/Processing";

export function buildBuildingWaysQuery(bbox: string): string {
  return `[out:json][timeout:10];way["building"](${bbox});out tags geom;`;
}

export function parseBuildingWays(elements: any[]): Building[] {
  return elements
    .filter(
      (element: any) =>
        element.type === "way" &&
        element.tags?.building &&
        Array.isArray(element.geometry) &&
        element.geometry.length >= 4,
    )
    .filter(
      (element: any, index: number, all: any[]) =>
        all.findIndex((other) => other.id === element.id) === index,
    )
    .map((element: any) => ({
      id: element.id,
      tags: element.tags,
      geometry: element.geometry.map((point: any) => ({ lat: point.lat, lng: point.lon })),
    }));
}
