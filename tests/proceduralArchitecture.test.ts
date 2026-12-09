import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import {
  generateBuildingBlueprint,
  detectRegionProfile,
  normalizeOsmColour,
} from "../src/architecture/proceduralEngine.ts";
import { generateBuildingGeometry } from "../src/architecture/buildingGeometry.ts";

function makeRectShape(w: number, h: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(w, 0);
  s.lineTo(w, h);
  s.lineTo(0, h);
  s.closePath();
  return s;
}

describe("Procedural Architecture Engine", () => {
  test("initializes road marking arrays before generating lane markings", async () => {
    const source = await readFile(
      new URL("../src/three/CityEnvironment.tsx", import.meta.url),
      "utf8",
    );
    const componentStart = source.indexOf("export function StreetFurnitureAndVegetation");
    const callbackStart = source.indexOf("} = useMemo(() => {", componentStart);
    const laneMarkingsDeclaration = source.indexOf(
      "const laneMarkings: PropTransform[] = [];",
      callbackStart,
    );
    const laneMarkingsUse = source.indexOf(
      "if (isMajor && laneMarkings.length < 4000)",
      callbackStart,
    );

    assert.ok(componentStart >= 0, "StreetFurnitureAndVegetation should exist");
    assert.ok(callbackStart > componentStart, "derived props should be generated in useMemo");
    assert.ok(
      laneMarkingsDeclaration > callbackStart && laneMarkingsDeclaration < laneMarkingsUse,
      "lane markings must be initialized inside the useMemo callback before being consumed",
    );
    assert.ok(source.includes("laneMarkings.push({"), "dashed road markings should still be generated");
  });

  test("produces deterministic blueprints across repeated calls for the same building", () => {
    const input = {
      id: 987654321,
      tags: { building: "apartments" },
      centroidLat: 17.4326,
      centroidLng: 78.4071,
      footprintAreaSqM: 320,
      heightMeters: 16,
      floorCount: 5,
    };

    const first = generateBuildingBlueprint(input);
    const second = generateBuildingBlueprint(input);

    assert.equal(first.seed, second.seed);
    assert.equal(first.styleFamily, second.styleFamily);
    assert.equal(first.palette.primary, second.palette.primary);
    assert.equal(first.roof.roofType, second.roof.roofType);
    assert.equal(first.facade.windowPattern, second.facade.windowPattern);
  });

  test("generates diverse visual identities for adjacent buildings with identical footprints", () => {
    const styles = new Set<string>();
    const colors = new Set<string>();
    const roofs = new Set<string>();

    for (let i = 0; i < 25; i++) {
      const bp = generateBuildingBlueprint({
        id: 1000 + i,
        tags: { building: "yes" },
        centroidLat: 40.758 + i * 0.0002,
        centroidLng: -73.985 + i * 0.0002,
        footprintAreaSqM: 280,
        heightMeters: 14,
        floorCount: 4,
      });
      styles.add(bp.styleFamily);
      colors.add(bp.palette.primary);
      roofs.add(bp.roof.roofType);
    }

    assert.ok(styles.size >= 3, "Adjacent generic buildings should exhibit multiple architectural styles");
    assert.ok(colors.size >= 4, "Adjacent buildings should vary across curated palettes");
    assert.ok(roofs.size >= 2, "Roofs should vary across buildings");
  });

  test("identifies Indian urban regions and avoids Western-only skyscrapers for residential buildings", () => {
    assert.equal(detectRegionProfile(17.385, 78.4867), "indian_urban"); // Hyderabad
    assert.equal(detectRegionProfile(12.9716, 77.5946), "indian_urban"); // Bengaluru
    assert.equal(detectRegionProfile(19.076, 72.8777), "indian_urban"); // Mumbai
    assert.equal(detectRegionProfile(13.0827, 80.2707), "indian_urban"); // Chennai

    let indianCount = 0;
    for (let i = 0; i < 20; i++) {
      const bp = generateBuildingBlueprint({
        id: 5000 + i,
        tags: { building: "house" },
        centroidLat: 17.42 + i * 0.0001,
        centroidLng: 78.44,
        footprintAreaSqM: 140,
        heightMeters: 7.5,
        floorCount: 2,
      });
      if (bp.styleFamily === "traditional_indian") indianCount++;
    }
    assert.ok(indianCount >= 10, "Indian residential buildings should strongly favor traditional_indian architecture");
  });

  test("respects explicit OSM tags and colour overrides", () => {
    const industrial = generateBuildingBlueprint({
      id: 42,
      tags: { building: "warehouse" },
      centroidLat: 37.77,
      centroidLng: -122.41,
      footprintAreaSqM: 1200,
      heightMeters: 9,
      floorCount: 1,
    });
    assert.equal(industrial.styleFamily, "industrial");
    assert.equal(industrial.styleSource, "osm_tags");
    assert.equal(industrial.roof.roofType, "metal_industrial");

    const customColor = generateBuildingBlueprint({
      id: 43,
      tags: { building: "commercial", "building:colour": "terracotta" },
      centroidLat: 40.75,
      centroidLng: -73.98,
      footprintAreaSqM: 600,
      heightMeters: 30,
      floorCount: 9,
    });
    assert.equal(customColor.styleFamily, "commercial");
    assert.equal(customColor.palette.primary, normalizeOsmColour("terracotta"));
  });

  test("generates multi-section 3D shell geometry, roofs, and instanced facade details", () => {
    const shape = makeRectShape(12, 8);
    const bp = generateBuildingBlueprint({
      id: 777,
      tags: { building: "hotel" },
      centroidLat: 40.75,
      centroidLng: -73.98,
      footprintAreaSqM: 420,
      heightMeters: 22,
      floorCount: 6,
    });

    const geom = generateBuildingGeometry(shape, 13.2, 6, bp);
    assert.ok(geom.sections.length >= 1, "Should produce one or more architectural volume sections");
    assert.ok(geom.plinthGeometry.getAttribute("position").count > 0, "Should build foundation plinth");
    assert.ok(geom.roofGeometry.getAttribute("position").count > 0, "Should build roof geometry");

    const totalWindows = geom.details.windowGlassLit.length + geom.details.windowGlassUnlit.length;
    assert.ok(totalWindows > 0, "Should place individual procedural windows across facades");
    assert.equal(
      geom.details.windowFrames.length,
      totalWindows,
      "Each window pane should have a matching frame"
    );

    geom.plinthGeometry.dispose();
    geom.roofGeometry.dispose();
    geom.fallbackSilhouetteGeometry.dispose();
    geom.sections.forEach((s) => s.geometry.dispose());
    geom.revealGeometries.forEach((g) => g.dispose());
  });
});
