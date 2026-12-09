import * as THREE from "three";
import {
  getWoodFloorTexture,
  getConcreteTexture,
  getConcreteTexturePair,
  getBrickTexture,
  getBrickTexturePair,
  getSandstoneTexturePair,
  getPlasterTexturePair,
  getCharcoalCladdingTexturePair,
  getMetalCladdingTexturePair,
  getWoodSlatsTexturePair,
  getRoofTileTexturePair,
  getWindowGridTexture,
} from "./textureGenerator.ts";
import type { BuildingBlueprint, SurfaceMaterialKind } from "../architecture/proceduralEngine.ts";
import type { TimeOfDay } from "../state/environmentStore.ts";

export interface BuildingStyle {
  buildingType: string;
  source: "osm_tags" | "procedural_fallback";
  facadeMaterial: THREE.MeshStandardMaterial;
  roofMaterial: THREE.MeshStandardMaterial;
  floorSlabMaterial: THREE.MeshStandardMaterial;
  interiorWallMaterial: THREE.MeshStandardMaterial;
  interiorFloorMaterial: THREE.MeshStandardMaterial;
  glassMaterial: THREE.MeshPhysicalMaterial;
}

const materialCache = new Map<string, THREE.Material>();

function getOrCreateStandardMaterial(
  key: string,
  parameters: THREE.MeshStandardMaterialParameters
): THREE.MeshStandardMaterial {
  if (!materialCache.has(key)) {
    materialCache.set(key, new THREE.MeshStandardMaterial(parameters));
  }
  return materialCache.get(key) as THREE.MeshStandardMaterial;
}

function getOrCreatePhysicalMaterial(
  key: string,
  parameters: THREE.MeshPhysicalMaterialParameters
): THREE.MeshPhysicalMaterial {
  if (!materialCache.has(key)) {
    materialCache.set(key, new THREE.MeshPhysicalMaterial(parameters));
  }
  return materialCache.get(key) as THREE.MeshPhysicalMaterial;
}

/**
 * Common architectural materials (preserved for backwards compatibility & tests)
 */
export const ArchitecturalMaterials = {
  Concrete: () =>
    getOrCreateStandardMaterial("arch_concrete", {
      color: "#8a94a0",
      roughness: 0.82,
      metalness: 0.05,
      map: getConcreteTexture(),
    }),

  WoodFlooring: () =>
    getOrCreateStandardMaterial("arch_wood_floor", {
      color: "#c49a6c",
      roughness: 0.45,
      metalness: 0.02,
      map: getWoodFloorTexture(),
    }),

  Brick: () =>
    getOrCreateStandardMaterial("arch_brick", {
      color: "#b4533c",
      roughness: 0.88,
      metalness: 0.02,
      map: getBrickTexture(),
    }),

  Glass: () =>
    getOrCreatePhysicalMaterial("arch_glass", {
      color: "#60a5fa",
      metalness: 0.1,
      roughness: 0.12,
      transmission: 0.85,
      thickness: 0.5,
      transparent: true,
      opacity: 0.65,
    }),

  CurtainWall: () =>
    getOrCreateStandardMaterial("arch_curtain_wall", {
      color: "#e2e8f0",
      roughness: 0.35,
      metalness: 0.25,
      map: getWindowGridTexture("#93c5fd"),
    }),

  Plaster: () =>
    getOrCreateStandardMaterial("arch_plaster", {
      color: "#f1f5f9",
      roughness: 0.92,
      metalness: 0.0,
    }),

  DarkSteel: () =>
    getOrCreateStandardMaterial("arch_dark_steel", {
      color: "#1e293b",
      roughness: 0.4,
      metalness: 0.6,
    }),

  RoofMembrane: () =>
    getOrCreateStandardMaterial("arch_roof_membrane", {
      color: "#334155",
      roughness: 0.95,
      metalness: 0.05,
    }),

  Highlight: () =>
    getOrCreateStandardMaterial("arch_selected_highlight", {
      color: "#38bdf8",
      roughness: 0.4,
      metalness: 0.1,
      emissive: "#0369a1",
      emissiveIntensity: 0.22,
    }),
};

/**
 * Shared cached PBR material lookup for any procedural surface kind + color.
 */
export function getSurfaceMaterial(
  kind: SurfaceMaterialKind,
  color: string,
  isSelected = false
): THREE.MeshStandardMaterial {
  if (isSelected) {
    return getOrCreateStandardMaterial(`sel_${kind}_${color}`, {
      color,
      roughness: 0.52,
      metalness: 0.1,
      emissive: "#0284c7",
      emissiveIntensity: 0.22,
    });
  }

  const key = `surf_${kind}_${color}`;
  if (materialCache.has(key)) {
    return materialCache.get(key) as THREE.MeshStandardMaterial;
  }

  switch (kind) {
    case "charcoal_cladding": {
      const pair = getCharcoalCladdingTexturePair();
      return getOrCreateStandardMaterial(key, {
        color,
        map: pair.map,
        bumpMap: pair.bumpMap,
        bumpScale: 0.04,
        roughness: 0.48,
        metalness: 0.28,
      });
    }
    case "architectural_concrete": {
      const pair = getConcreteTexturePair();
      return getOrCreateStandardMaterial(key, {
        color,
        map: pair.map,
        bumpMap: pair.bumpMap,
        bumpScale: 0.035,
        roughness: 0.84,
        metalness: 0.04,
      });
    }
    case "painted_plaster": {
      const pair = getPlasterTexturePair();
      return getOrCreateStandardMaterial(key, {
        color,
        map: pair.map,
        bumpMap: pair.bumpMap,
        bumpScale: 0.025,
        roughness: 0.88,
        metalness: 0.02,
      });
    }
    case "brick": {
      const pair = getBrickTexturePair();
      return getOrCreateStandardMaterial(key, {
        color,
        map: pair.map,
        bumpMap: pair.bumpMap,
        bumpScale: 0.06,
        roughness: 0.87,
        metalness: 0.02,
      });
    }
    case "sandstone": {
      const pair = getSandstoneTexturePair();
      return getOrCreateStandardMaterial(key, {
        color,
        map: pair.map,
        bumpMap: pair.bumpMap,
        bumpScale: 0.055,
        roughness: 0.82,
        metalness: 0.03,
      });
    }
    case "metal_cladding": {
      const pair = getMetalCladdingTexturePair();
      return getOrCreateStandardMaterial(key, {
        color,
        map: pair.map,
        bumpMap: pair.bumpMap,
        bumpScale: 0.06,
        roughness: 0.42,
        metalness: 0.55,
      });
    }
    case "wood_slats": {
      const pair = getWoodSlatsTexturePair();
      return getOrCreateStandardMaterial(key, {
        color,
        map: pair.map,
        bumpMap: pair.bumpMap,
        bumpScale: 0.05,
        roughness: 0.65,
        metalness: 0.04,
      });
    }
    case "curtain_wall": {
      return getOrCreateStandardMaterial(key, {
        color,
        map: getWindowGridTexture("#78a7cc"),
        roughness: 0.28,
        metalness: 0.45,
      });
    }
  }
}

export function getRoofMaterial(
  blueprint: BuildingBlueprint,
  isSelected = false
): THREE.MeshStandardMaterial {
  if (isSelected) return ArchitecturalMaterials.Highlight();

  const { roofType } = blueprint.roof;
  const color = blueprint.palette.roof;
  const key = `roof_${roofType}_${color}`;

  if (roofType === "sloped_hip" || roofType === "sloped_gable") {
    const pair = getRoofTileTexturePair();
    return getOrCreateStandardMaterial(key, {
      color,
      map: pair.map,
      bumpMap: pair.bumpMap,
      bumpScale: 0.08,
      roughness: 0.86,
      metalness: 0.05,
    });
  }
  if (roofType === "metal_industrial") {
    const pair = getMetalCladdingTexturePair();
    return getOrCreateStandardMaterial(key, {
      color,
      map: pair.map,
      bumpMap: pair.bumpMap,
      bumpScale: 0.06,
      roughness: 0.48,
      metalness: 0.48,
    });
  }
  if (roofType === "terrace_garden") {
    const pair = getConcreteTexturePair();
    return getOrCreateStandardMaterial(key, {
      color: "#6b7d65",
      map: pair.map,
      bumpMap: pair.bumpMap,
      bumpScale: 0.03,
      roughness: 0.92,
      metalness: 0.02,
    });
  }
  const pair = getConcreteTexturePair();
  return getOrCreateStandardMaterial(key, {
    color,
    map: pair.map,
    bumpMap: pair.bumpMap,
    bumpScale: 0.03,
    roughness: 0.92,
    metalness: 0.04,
  });
}

/**
 * Shared instanced materials for city-wide architectural details.
 */
export function getSharedDetailMaterials(timeOfDay: TimeOfDay) {
  const isNight = timeOfDay === "night";
  const isGolden = timeOfDay === "golden_hour";

  return {
    windowFrame: getOrCreateStandardMaterial("det_window_frame", {
      color: "#222933",
      roughness: 0.38,
      metalness: 0.65,
    }),
    windowGlass: getOrCreateStandardMaterial(`det_glass_${timeOfDay}`, {
      color: isNight ? "#1e2e40" : isGolden ? "#5a768c" : "#4b718f",
      roughness: 0.1,
      metalness: 0.62,
      envMapIntensity: isNight ? 0.55 : isGolden ? 1.45 : 1.15,
    }),
    litWindowGlass: getOrCreateStandardMaterial(`det_lit_glass_${timeOfDay}`, {
      color: isNight ? "#ffd28a" : isGolden ? "#f5c278" : "#6e8a9e",
      roughness: isNight ? 0.25 : 0.12,
      metalness: isNight ? 0.1 : 0.5,
      emissive: isNight ? "#ffaa3b" : isGolden ? "#ff9f2e" : "#000000",
      emissiveIntensity: isNight ? 1.85 : isGolden ? 0.68 : 0,
    }),
    sunshade: getOrCreateStandardMaterial("det_sunshade", {
      color: "#d4cec3",
      roughness: 0.78,
      metalness: 0.08,
    }),
    fin: getOrCreateStandardMaterial("det_fin", {
      color: "#333c48",
      roughness: 0.42,
      metalness: 0.55,
    }),
    balconySlab: getOrCreateStandardMaterial("det_balcony_slab", {
      color: "#cfd3d8",
      roughness: 0.82,
      metalness: 0.06,
    }),
    balconyRail: getOrCreateStandardMaterial("det_balcony_rail", {
      color: "#1e242d",
      roughness: 0.38,
      metalness: 0.72,
    }),
    waterTank: getOrCreateStandardMaterial("det_water_tank", {
      color: "#1d4e7a",
      roughness: 0.52,
      metalness: 0.12,
    }),
    hvac: getOrCreateStandardMaterial("det_hvac", {
      color: "#94a3b8",
      roughness: 0.55,
      metalness: 0.45,
    }),
    solarPanel: getOrCreateStandardMaterial("det_solar_panel", {
      color: "#182b49",
      roughness: 0.18,
      metalness: 0.7,
    }),
    rooftopGreenery: getOrCreateStandardMaterial("det_rooftop_green", {
      color: "#3b6e3f",
      roughness: 0.9,
      metalness: 0.02,
    }),
    shadowReveal: getOrCreateStandardMaterial("det_shadow_reveal", {
      color: "#151920",
      roughness: 0.6,
      metalness: 0.35,
    }),
  };
}

/**
 * Resolve building appearance based on OSM tags with intelligent procedural fallbacks
 * (Preserved API for floor inspection & unit tests)
 */
export function getBuildingStyle(
  tags: Record<string, string> = {},
  isSelected = false
): BuildingStyle {
  if (isSelected) {
    return {
      buildingType: tags.building || "selected",
      source: "osm_tags",
      facadeMaterial: ArchitecturalMaterials.Highlight(),
      roofMaterial: ArchitecturalMaterials.RoofMembrane(),
      floorSlabMaterial: ArchitecturalMaterials.DarkSteel(),
      interiorWallMaterial: ArchitecturalMaterials.Plaster(),
      interiorFloorMaterial: ArchitecturalMaterials.WoodFlooring(),
      glassMaterial: ArchitecturalMaterials.Glass(),
    };
  }

  const rawBuilding = (tags.building || "").toLowerCase();
  const rawAmenity = (tags.amenity || "").toLowerCase();
  const rawColour = tags["building:colour"] || tags.colour;
  const rawMaterial = tags["building:material"] || tags.material;

  const hasExplicitColorOrMaterial = Boolean(rawColour || rawMaterial);

  if (
    rawBuilding === "hospital" ||
    rawAmenity === "hospital" ||
    rawAmenity === "clinic"
  ) {
    return {
      buildingType: "Hospital",
      source: hasExplicitColorOrMaterial ? "osm_tags" : "procedural_fallback",
      facadeMaterial: getOrCreateStandardMaterial("bld_hospital_facade", {
        color: rawColour || "#f8fafc",
        roughness: 0.7,
        metalness: 0.05,
      }),
      roofMaterial: ArchitecturalMaterials.RoofMembrane(),
      floorSlabMaterial: ArchitecturalMaterials.Concrete(),
      interiorWallMaterial: ArchitecturalMaterials.Plaster(),
      interiorFloorMaterial: getOrCreateStandardMaterial("hospital_floor", {
        color: "#e2e8f0",
        roughness: 0.3,
      }),
      glassMaterial: ArchitecturalMaterials.Glass(),
    };
  }

  if (
    rawBuilding === "commercial" ||
    rawBuilding === "office" ||
    rawBuilding === "hotel"
  ) {
    return {
      buildingType: "Commercial Office",
      source: hasExplicitColorOrMaterial ? "osm_tags" : "procedural_fallback",
      facadeMaterial: rawColour
        ? getOrCreateStandardMaterial(`bld_office_${rawColour}`, {
            color: rawColour,
            roughness: 0.45,
            metalness: 0.2,
          })
        : ArchitecturalMaterials.CurtainWall(),
      roofMaterial: ArchitecturalMaterials.RoofMembrane(),
      floorSlabMaterial: ArchitecturalMaterials.DarkSteel(),
      interiorWallMaterial: ArchitecturalMaterials.Plaster(),
      interiorFloorMaterial: ArchitecturalMaterials.WoodFlooring(),
      glassMaterial: ArchitecturalMaterials.Glass(),
    };
  }

  if (
    rawBuilding === "residential" ||
    rawBuilding === "apartments" ||
    rawBuilding === "house" ||
    rawBuilding === "terrace" ||
    rawBuilding === "detached"
  ) {
    return {
      buildingType: "Residential",
      source: hasExplicitColorOrMaterial ? "osm_tags" : "procedural_fallback",
      facadeMaterial: rawColour
        ? getOrCreateStandardMaterial(`bld_residential_${rawColour}`, {
            color: rawColour,
            roughness: 0.85,
          })
        : ArchitecturalMaterials.Brick(),
      roofMaterial: getOrCreateStandardMaterial("bld_roof_tile", {
        color: tags["roof:colour"] || "#991b1b",
        roughness: 0.9,
      }),
      floorSlabMaterial: ArchitecturalMaterials.Concrete(),
      interiorWallMaterial: ArchitecturalMaterials.Plaster(),
      interiorFloorMaterial: ArchitecturalMaterials.WoodFlooring(),
      glassMaterial: ArchitecturalMaterials.Glass(),
    };
  }

  if (rawBuilding === "industrial" || rawBuilding === "warehouse") {
    return {
      buildingType: "Industrial",
      source: hasExplicitColorOrMaterial ? "osm_tags" : "procedural_fallback",
      facadeMaterial: getOrCreateStandardMaterial("bld_industrial", {
        color: rawColour || "#64748b",
        roughness: 0.75,
        metalness: 0.35,
      }),
      roofMaterial: ArchitecturalMaterials.RoofMembrane(),
      floorSlabMaterial: ArchitecturalMaterials.Concrete(),
      interiorWallMaterial: ArchitecturalMaterials.Concrete(),
      interiorFloorMaterial: ArchitecturalMaterials.Concrete(),
      glassMaterial: ArchitecturalMaterials.Glass(),
    };
  }

  return {
    buildingType: tags.building ? tags.building.replace(/_/g, " ") : "Building",
    source: hasExplicitColorOrMaterial ? "osm_tags" : "procedural_fallback",
    facadeMaterial: getOrCreateStandardMaterial(`bld_generic_${rawColour || "default"}`, {
      color: rawColour || "#94a3b8",
      roughness: 0.75,
      metalness: 0.08,
      map: getConcreteTexture(),
    }),
    roofMaterial: ArchitecturalMaterials.RoofMembrane(),
    floorSlabMaterial: ArchitecturalMaterials.DarkSteel(),
    interiorWallMaterial: ArchitecturalMaterials.Plaster(),
    interiorFloorMaterial: ArchitecturalMaterials.WoodFlooring(),
    glassMaterial: ArchitecturalMaterials.Glass(),
  };
}
