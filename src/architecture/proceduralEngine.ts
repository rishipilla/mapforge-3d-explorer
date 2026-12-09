export type ArchitecturalStyleFamily =
  | "modern_luxury"
  | "contemporary_residential"
  | "traditional_indian"
  | "commercial"
  | "industrial"
  | "traditional_historic";

export type RegionProfile =
  | "indian_urban"
  | "european_historic"
  | "east_asian_dense"
  | "north_american_modern"
  | "global_urban";

export type SurfaceMaterialKind =
  | "charcoal_cladding"
  | "architectural_concrete"
  | "painted_plaster"
  | "brick"
  | "sandstone"
  | "curtain_wall"
  | "metal_cladding"
  | "wood_slats";

export type WindowPattern =
  | "luxury_panoramic"
  | "punched_grid"
  | "ribbon_bands"
  | "curtain_wall"
  | "indian_chajja"
  | "tall_arched"
  | "clerestory";

export type BalconyStyle = "glass_rail" | "metal_picket" | "masonry_indian" | "none";

export type RoofType =
  | "flat_parapet"
  | "sloped_gable"
  | "sloped_hip"
  | "terrace_garden"
  | "metal_industrial"
  | "stepped_crown";

export interface ArchitecturalPalette {
  name: string;
  primary: string;
  secondary: string;
  plinth: string;
  trim: string;
  roof: string;
  glass: string;
  interiorGlow: string;
}

export interface BuildingSectionSpec {
  levelStart: number;
  levelEnd: number;
  scaleX: number;
  scaleY: number;
  offsetX: number;
  offsetY: number;
  materialKind: SurfaceMaterialKind;
  color: string;
  hasShadowReveal: boolean;
}

export interface BuildingBlueprint {
  seed: number;
  styleFamily: ArchitecturalStyleFamily;
  styleLabel: string;
  regionProfile: RegionProfile;
  styleSource: "osm_tags" | "procedural_blueprint";
  palette: ArchitecturalPalette;
  primaryMaterialKind: SurfaceMaterialKind;
  secondaryMaterialKind: SurfaceMaterialKind;
  plinthHeight: number;
  groundFloorHeight: number;
  typicalFloorHeight: number;
  sections: BuildingSectionSpec[];
  facade: {
    windowPattern: WindowPattern;
    windowWidth: number;
    windowHeight: number;
    sillHeight: number;
    baySpacing: number;
    recessDepth: number;
    hasFrames: boolean;
    hasSunshades: boolean;
    hasVerticalFins: boolean;
    finSpacing: number;
    balconyProbability: number;
    balconyDepth: number;
    balconyStyle: BalconyStyle;
    hasGroundStorefront: boolean;
    hasEntranceCanopy: boolean;
    hasCompoundWall: boolean;
    litWindowRatio: number;
  };
  roof: {
    roofType: RoofType;
    roofPitch: number;
    parapetHeight: number;
    overhang: number;
    hasSolarPanels: boolean;
    hasWaterTank: boolean;
    hasHvac: boolean;
    hasSkylight: boolean;
    hasRooftopGarden: boolean;
  };
}

/**
 * Curated architectural color tokens (refined, never neon or garish).
 */
export const ARCHITECTURAL_COLORS = {
  charcoal: "#232830",
  graphite: "#333942",
  slateGrey: "#525d6b",
  warmWhite: "#f2efe9",
  cream: "#ede4d3",
  sandstone: "#d6be9c",
  terracotta: "#b85d43",
  brickRed: "#964638",
  darkBrown: "#4a382d",
  naturalWood: "#9e734e",
  bronze: "#7b634a",
  champagne: "#c7b8a1",
  deepBlue: "#263b52",
  mutedGreen: "#5e7464",
  concreteGrey: "#8d949c",
  warmBeige: "#d8ccb8",
  ochrePlaster: "#cfa46e",
  indianCoral: "#c97d63",
  indianMint: "#b8cabd",
  indianIvory: "#ebe5d8",
} as const;

const LUXURY_PALETTES: ArchitecturalPalette[] = [
  {
    name: "Obsidian & Warm Amber",
    primary: ARCHITECTURAL_COLORS.charcoal,
    secondary: ARCHITECTURAL_COLORS.concreteGrey,
    plinth: ARCHITECTURAL_COLORS.warmBeige,
    trim: "#181c22",
    roof: ARCHITECTURAL_COLORS.graphite,
    glass: "#52687a",
    interiorGlow: "#ffb454",
  },
  {
    name: "Graphite & Bronze Cedar",
    primary: ARCHITECTURAL_COLORS.graphite,
    secondary: ARCHITECTURAL_COLORS.naturalWood,
    plinth: ARCHITECTURAL_COLORS.concreteGrey,
    trim: ARCHITECTURAL_COLORS.bronze,
    roof: ARCHITECTURAL_COLORS.charcoal,
    glass: "#4d677c",
    interiorGlow: "#ffbe6b",
  },
  {
    name: "Champagne Limestone & Charcoal",
    primary: ARCHITECTURAL_COLORS.champagne,
    secondary: ARCHITECTURAL_COLORS.charcoal,
    plinth: ARCHITECTURAL_COLORS.slateGrey,
    trim: ARCHITECTURAL_COLORS.darkBrown,
    roof: ARCHITECTURAL_COLORS.graphite,
    glass: "#58758c",
    interiorGlow: "#ffd089",
  },
];

const CONTEMPORARY_RESIDENTIAL_PALETTES: ArchitecturalPalette[] = [
  {
    name: "Warm Plaster & Slate",
    primary: ARCHITECTURAL_COLORS.warmWhite,
    secondary: ARCHITECTURAL_COLORS.slateGrey,
    plinth: ARCHITECTURAL_COLORS.concreteGrey,
    trim: ARCHITECTURAL_COLORS.graphite,
    roof: ARCHITECTURAL_COLORS.slateGrey,
    glass: "#62829c",
    interiorGlow: "#ffd38c",
  },
  {
    name: "Terracotta & Cream",
    primary: ARCHITECTURAL_COLORS.cream,
    secondary: ARCHITECTURAL_COLORS.terracotta,
    plinth: ARCHITECTURAL_COLORS.concreteGrey,
    trim: ARCHITECTURAL_COLORS.darkBrown,
    roof: ARCHITECTURAL_COLORS.terracotta,
    glass: "#5f7f96",
    interiorGlow: "#ffca7a",
  },
  {
    name: "Sage & Warm Concrete",
    primary: ARCHITECTURAL_COLORS.mutedGreen,
    secondary: ARCHITECTURAL_COLORS.warmBeige,
    plinth: ARCHITECTURAL_COLORS.slateGrey,
    trim: ARCHITECTURAL_COLORS.charcoal,
    roof: ARCHITECTURAL_COLORS.graphite,
    glass: "#5a7c92",
    interiorGlow: "#ffd99c",
  },
  {
    name: "Nordic Brick & White",
    primary: ARCHITECTURAL_COLORS.brickRed,
    secondary: ARCHITECTURAL_COLORS.warmWhite,
    plinth: ARCHITECTURAL_COLORS.concreteGrey,
    trim: ARCHITECTURAL_COLORS.charcoal,
    roof: ARCHITECTURAL_COLORS.darkBrown,
    glass: "#5c798f",
    interiorGlow: "#ffc675",
  },
];

const INDIAN_URBAN_PALETTES: ArchitecturalPalette[] = [
  {
    name: "Deccan Cream & Terracotta",
    primary: ARCHITECTURAL_COLORS.indianIvory,
    secondary: ARCHITECTURAL_COLORS.terracotta,
    plinth: ARCHITECTURAL_COLORS.concreteGrey,
    trim: ARCHITECTURAL_COLORS.darkBrown,
    roof: ARCHITECTURAL_COLORS.warmBeige,
    glass: "#4f6d82",
    interiorGlow: "#ffcb78",
  },
  {
    name: "Sandstone & Warm Ochre",
    primary: ARCHITECTURAL_COLORS.sandstone,
    secondary: ARCHITECTURAL_COLORS.ochrePlaster,
    plinth: ARCHITECTURAL_COLORS.slateGrey,
    trim: ARCHITECTURAL_COLORS.bronze,
    roof: ARCHITECTURAL_COLORS.concreteGrey,
    glass: "#526f84",
    interiorGlow: "#ffd58f",
  },
  {
    name: "Bengaluru Sage & Ivory",
    primary: ARCHITECTURAL_COLORS.indianMint,
    secondary: ARCHITECTURAL_COLORS.warmWhite,
    plinth: ARCHITECTURAL_COLORS.concreteGrey,
    trim: ARCHITECTURAL_COLORS.graphite,
    roof: ARCHITECTURAL_COLORS.concreteGrey,
    glass: "#58778c",
    interiorGlow: "#ffcf82",
  },
  {
    name: "Mylapore Coral & Sandstone",
    primary: ARCHITECTURAL_COLORS.warmBeige,
    secondary: ARCHITECTURAL_COLORS.indianCoral,
    plinth: ARCHITECTURAL_COLORS.darkBrown,
    trim: ARCHITECTURAL_COLORS.naturalWood,
    roof: ARCHITECTURAL_COLORS.terracotta,
    glass: "#4f6a7d",
    interiorGlow: "#ffc36e",
  },
  {
    name: "Jubilee Hills Contemporary",
    primary: ARCHITECTURAL_COLORS.warmWhite,
    secondary: ARCHITECTURAL_COLORS.charcoal,
    plinth: ARCHITECTURAL_COLORS.sandstone,
    trim: ARCHITECTURAL_COLORS.naturalWood,
    roof: ARCHITECTURAL_COLORS.slateGrey,
    glass: "#4a6578",
    interiorGlow: "#ffbe63",
  },
];

const COMMERCIAL_PALETTES: ArchitecturalPalette[] = [
  {
    name: "Deep Azure Curtain Wall",
    primary: ARCHITECTURAL_COLORS.deepBlue,
    secondary: ARCHITECTURAL_COLORS.slateGrey,
    plinth: ARCHITECTURAL_COLORS.charcoal,
    trim: "#94a3b8",
    roof: ARCHITECTURAL_COLORS.graphite,
    glass: "#4c789c",
    interiorGlow: "#ffe2ad",
  },
  {
    name: "Graphite & Champagne Steel",
    primary: ARCHITECTURAL_COLORS.graphite,
    secondary: ARCHITECTURAL_COLORS.champagne,
    plinth: ARCHITECTURAL_COLORS.charcoal,
    trim: ARCHITECTURAL_COLORS.bronze,
    roof: ARCHITECTURAL_COLORS.slateGrey,
    glass: "#597e99",
    interiorGlow: "#ffd896",
  },
  {
    name: "Silver Aluminium & Glass",
    primary: "#7b8794",
    secondary: ARCHITECTURAL_COLORS.deepBlue,
    plinth: ARCHITECTURAL_COLORS.slateGrey,
    trim: "#cbd5e1",
    roof: ARCHITECTURAL_COLORS.graphite,
    glass: "#5e89ab",
    interiorGlow: "#fff0c4",
  },
];

const INDUSTRIAL_PALETTES: ArchitecturalPalette[] = [
  {
    name: "Galvanized Slate & Steel",
    primary: ARCHITECTURAL_COLORS.slateGrey,
    secondary: ARCHITECTURAL_COLORS.concreteGrey,
    plinth: "#4a5058",
    trim: ARCHITECTURAL_COLORS.charcoal,
    roof: "#626d7a",
    glass: "#5c7080",
    interiorGlow: "#ffdf9e",
  },
  {
    name: "Industrial Ochre & Concrete",
    primary: ARCHITECTURAL_COLORS.concreteGrey,
    secondary: ARCHITECTURAL_COLORS.bronze,
    plinth: ARCHITECTURAL_COLORS.graphite,
    trim: ARCHITECTURAL_COLORS.charcoal,
    roof: ARCHITECTURAL_COLORS.slateGrey,
    glass: "#536778",
    interiorGlow: "#ffd685",
  },
];

const HISTORIC_PALETTES: ArchitecturalPalette[] = [
  {
    name: "Heritage Red Brick",
    primary: ARCHITECTURAL_COLORS.brickRed,
    secondary: ARCHITECTURAL_COLORS.sandstone,
    plinth: ARCHITECTURAL_COLORS.slateGrey,
    trim: ARCHITECTURAL_COLORS.cream,
    roof: ARCHITECTURAL_COLORS.darkBrown,
    glass: "#4a6173",
    interiorGlow: "#ffbf69",
  },
  {
    name: "Warm Sandstone Ashlar",
    primary: ARCHITECTURAL_COLORS.sandstone,
    secondary: ARCHITECTURAL_COLORS.darkBrown,
    plinth: ARCHITECTURAL_COLORS.concreteGrey,
    trim: ARCHITECTURAL_COLORS.warmWhite,
    roof: ARCHITECTURAL_COLORS.terracotta,
    glass: "#4c6273",
    interiorGlow: "#ffc978",
  },
  {
    name: "Aged Brownstone",
    primary: ARCHITECTURAL_COLORS.darkBrown,
    secondary: ARCHITECTURAL_COLORS.terracotta,
    plinth: ARCHITECTURAL_COLORS.slateGrey,
    trim: ARCHITECTURAL_COLORS.champagne,
    roof: ARCHITECTURAL_COLORS.graphite,
    glass: "#475c6e",
    interiorGlow: "#ffb95e",
  },
];

/**
 * Fast deterministic 32-bit FNV-1a string hash.
 */
export function hashString(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Mulberry32 deterministic PRNG returning [0, 1).
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(arr: readonly T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Normalize CSS/OSM colour strings safely.
 */
export function normalizeOsmColour(raw?: string): string | null {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;
  if (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(cleaned)) {
    return cleaned;
  }
  const named: Record<string, string> = {
    white: ARCHITECTURAL_COLORS.warmWhite,
    cream: ARCHITECTURAL_COLORS.cream,
    beige: ARCHITECTURAL_COLORS.warmBeige,
    yellow: ARCHITECTURAL_COLORS.ochrePlaster,
    orange: ARCHITECTURAL_COLORS.terracotta,
    red: ARCHITECTURAL_COLORS.brickRed,
    brown: ARCHITECTURAL_COLORS.darkBrown,
    grey: ARCHITECTURAL_COLORS.concreteGrey,
    gray: ARCHITECTURAL_COLORS.concreteGrey,
    black: ARCHITECTURAL_COLORS.charcoal,
    blue: ARCHITECTURAL_COLORS.deepBlue,
    green: ARCHITECTURAL_COLORS.mutedGreen,
    tan: ARCHITECTURAL_COLORS.sandstone,
    sand: ARCHITECTURAL_COLORS.sandstone,
    terracotta: ARCHITECTURAL_COLORS.terracotta,
    brick: ARCHITECTURAL_COLORS.brickRed,
    silver: "#9aa5b1",
  };
  return named[cleaned] ?? null;
}

/**
 * Detects geographic region from lat/lng and OSM address tags so cities look locally authentic.
 */
export function detectRegionProfile(
  lat: number,
  lng: number,
  tags: Record<string, string> = {}
): RegionProfile {
  const country = (tags["addr:country"] || "").toUpperCase();
  const city = (tags["addr:city"] || "").toLowerCase();

  if (
    country === "IN" ||
    /hyderabad|bengaluru|bangalore|mumbai|chennai|delhi|pune|kolkata|ahmedabad|jaipur|kochi/.test(
      city
    ) ||
    (lat >= 6 && lat <= 37 && lng >= 68 && lng <= 98)
  ) {
    return "indian_urban";
  }
  if (lat >= 36 && lat <= 62 && lng >= -11 && lng <= 32) {
    return "european_historic";
  }
  if (lat >= 20 && lat <= 46 && lng >= 100 && lng <= 146) {
    return "east_asian_dense";
  }
  if (lat >= 24 && lat <= 60 && lng >= -130 && lng <= -55) {
    return "north_american_modern";
  }
  return "global_urban";
}

function getStyleDisplayName(family: ArchitecturalStyleFamily): string {
  switch (family) {
    case "modern_luxury":
      return "Modern Luxury";
    case "contemporary_residential":
      return "Contemporary Residential";
    case "traditional_indian":
      return "Traditional Indian Urban";
    case "commercial":
      return "Commercial & Office";
    case "industrial":
      return "Industrial & Warehouse";
    case "traditional_historic":
      return "Traditional & Historic";
  }
}

export interface BlueprintInput {
  id: string | number;
  tags?: Record<string, string>;
  centroidLat: number;
  centroidLng: number;
  footprintAreaSqM: number;
  heightMeters: number;
  floorCount: number;
  aspectRatio?: number;
}

/**
 * Generates a deterministic architectural blueprint for a building.
 * Identical OSM buildings at the same geographic location always retain their identity.
 */
export function generateBuildingBlueprint(input: BlueprintInput): BuildingBlueprint {
  const tags = input.tags ?? {};
  const seedKey = [
    String(input.id ?? "bld"),
    Math.round(input.centroidLat * 1e5),
    Math.round(input.centroidLng * 1e5),
    Math.round(input.footprintAreaSqM),
  ].join(":");
  const seed = hashString(seedKey);
  const rng = createSeededRng(seed);

  const regionProfile = detectRegionProfile(input.centroidLat, input.centroidLng, tags);
  const rawBuilding = (tags.building || "").toLowerCase();
  const rawAmenity = (tags.amenity || "").toLowerCase();
  const rawMaterial = (tags["building:material"] || tags.material || "").toLowerCase();
  const hasHistoricTag = Boolean(tags.historic || tags.heritage);

  let styleFamily: ArchitecturalStyleFamily;
  let styleSource: "osm_tags" | "procedural_blueprint" = "procedural_blueprint";

  if (
    rawBuilding === "industrial" ||
    rawBuilding === "warehouse" ||
    rawBuilding === "factory" ||
    rawBuilding === "manufacture" ||
    rawBuilding === "hangar" ||
    rawBuilding === "shed"
  ) {
    styleFamily = "industrial";
    styleSource = "osm_tags";
  } else if (
    rawBuilding === "commercial" ||
    rawBuilding === "office" ||
    rawBuilding === "retail" ||
    rawBuilding === "supermarket" ||
    rawBuilding === "hotel" ||
    rawBuilding === "hospital" ||
    rawAmenity === "hospital" ||
    rawAmenity === "bank" ||
    Boolean(tags.shop)
  ) {
    styleFamily =
      rawBuilding === "hotel" && input.floorCount >= 4 && rng() < 0.45
        ? "modern_luxury"
        : "commercial";
    styleSource = "osm_tags";
  } else if (
    hasHistoricTag ||
    rawBuilding === "church" ||
    rawBuilding === "cathedral" ||
    rawBuilding === "chapel" ||
    rawBuilding === "civic" ||
    rawBuilding === "public" ||
    rawBuilding === "castle" ||
    rawMaterial === "brick" ||
    rawMaterial === "stone"
  ) {
    styleFamily =
      regionProfile === "indian_urban" && !hasHistoricTag && rawMaterial !== "brick"
        ? "traditional_indian"
        : "traditional_historic";
    styleSource = "osm_tags";
  } else if (
    rawBuilding === "house" ||
    rawBuilding === "detached" ||
    rawBuilding === "bungalow" ||
    rawBuilding === "villa" ||
    rawBuilding === "residential" ||
    rawBuilding === "apartments" ||
    rawBuilding === "terrace" ||
    rawBuilding === "semidetached_house"
  ) {
    styleSource = "osm_tags";
    if (regionProfile === "indian_urban") {
      if ((rawBuilding === "villa" || rawBuilding === "detached") && rng() < 0.28) {
        styleFamily = "modern_luxury";
      } else if (input.floorCount >= 7 && rng() < 0.35) {
        styleFamily = "contemporary_residential";
      } else {
        styleFamily = rng() < 0.78 ? "traditional_indian" : "contemporary_residential";
      }
    } else if ((rawBuilding === "villa" || rawBuilding === "detached") && rng() < 0.28) {
      styleFamily = "modern_luxury";
    } else if ((rawBuilding === "terrace" || rawBuilding === "house") && regionProfile === "european_historic" && rng() < 0.48) {
      styleFamily = "traditional_historic";
    } else {
      styleFamily = "contemporary_residential";
    }
  } else {
    // Generic `building=yes` or untagged footprint -> contextual procedural distribution
    const roll = rng();
    if (regionProfile === "indian_urban") {
      if (input.floorCount >= 8 || input.heightMeters >= 24) {
        styleFamily = roll < 0.5 ? "commercial" : roll < 0.8 ? "modern_luxury" : "contemporary_residential";
      } else if (input.footprintAreaSqM > 900 && input.heightMeters <= 12) {
        styleFamily = roll < 0.45 ? "industrial" : roll < 0.75 ? "commercial" : "traditional_indian";
      } else if (roll < 0.62) {
        styleFamily = "traditional_indian";
      } else if (roll < 0.84) {
        styleFamily = "contemporary_residential";
      } else if (roll < 0.94) {
        styleFamily = "modern_luxury";
      } else {
        styleFamily = "commercial";
      }
    } else if (regionProfile === "european_historic") {
      if (input.floorCount >= 8) {
        styleFamily = roll < 0.6 ? "commercial" : "modern_luxury";
      } else if (input.footprintAreaSqM > 1100 && input.heightMeters <= 11) {
        styleFamily = roll < 0.55 ? "industrial" : "commercial";
      } else if (roll < 0.44) {
        styleFamily = "traditional_historic";
      } else if (roll < 0.8) {
        styleFamily = "contemporary_residential";
      } else if (roll < 0.91) {
        styleFamily = "commercial";
      } else {
        styleFamily = "modern_luxury";
      }
    } else {
      if (input.floorCount >= 8 || input.heightMeters >= 24) {
        styleFamily = roll < 0.55 ? "commercial" : roll < 0.82 ? "modern_luxury" : "contemporary_residential";
      } else if (input.footprintAreaSqM > 1000 && input.heightMeters <= 11) {
        styleFamily = roll < 0.55 ? "industrial" : "commercial";
      } else if (roll < 0.46) {
        styleFamily = "contemporary_residential";
      } else if (roll < 0.68) {
        styleFamily = "traditional_historic";
      } else if (roll < 0.85) {
        styleFamily = "modern_luxury";
      } else {
        styleFamily = "commercial";
      }
    }
  }

  // Pick palette & honor explicit OSM colour tags if valid
  const palettePool =
    styleFamily === "modern_luxury"
      ? LUXURY_PALETTES
      : styleFamily === "traditional_indian"
        ? INDIAN_URBAN_PALETTES
        : styleFamily === "commercial"
          ? COMMERCIAL_PALETTES
          : styleFamily === "industrial"
            ? INDUSTRIAL_PALETTES
            : styleFamily === "traditional_historic"
              ? HISTORIC_PALETTES
              : CONTEMPORARY_RESIDENTIAL_PALETTES;

  const basePalette = pick(palettePool, rng);
  const osmColour = normalizeOsmColour(tags["building:colour"] || tags.colour);
  const osmRoofColour = normalizeOsmColour(tags["roof:colour"]);

  const palette: ArchitecturalPalette = {
    ...basePalette,
    primary: osmColour ?? basePalette.primary,
    roof: osmRoofColour ?? basePalette.roof,
  };

  // Primary & secondary material kinds
  let primaryMaterialKind: SurfaceMaterialKind = "painted_plaster";
  let secondaryMaterialKind: SurfaceMaterialKind = "architectural_concrete";

  if (styleFamily === "modern_luxury") {
    primaryMaterialKind = rng() < 0.65 ? "charcoal_cladding" : "architectural_concrete";
    secondaryMaterialKind = rng() < 0.55 ? "wood_slats" : "architectural_concrete";
  } else if (styleFamily === "contemporary_residential") {
    primaryMaterialKind = rng() < 0.35 ? "brick" : "painted_plaster";
    secondaryMaterialKind = rng() < 0.5 ? "architectural_concrete" : "wood_slats";
  } else if (styleFamily === "traditional_indian") {
    primaryMaterialKind = rng() < 0.72 ? "painted_plaster" : "sandstone";
    secondaryMaterialKind = rng() < 0.6 ? "brick" : "architectural_concrete";
  } else if (styleFamily === "commercial") {
    primaryMaterialKind = rng() < 0.72 ? "curtain_wall" : "metal_cladding";
    secondaryMaterialKind = "architectural_concrete";
  } else if (styleFamily === "industrial") {
    primaryMaterialKind = rng() < 0.65 ? "metal_cladding" : "architectural_concrete";
    secondaryMaterialKind = "architectural_concrete";
  } else {
    primaryMaterialKind = rng() < 0.58 ? "brick" : "sandstone";
    secondaryMaterialKind = "sandstone";
  }

  if (rawMaterial === "brick") primaryMaterialKind = "brick";
  if (rawMaterial === "glass") primaryMaterialKind = "curtain_wall";
  if (rawMaterial === "concrete") primaryMaterialKind = "architectural_concrete";
  if (rawMaterial === "wood") primaryMaterialKind = "wood_slats";
  if (rawMaterial === "metal") primaryMaterialKind = "metal_cladding";
  if (rawMaterial === "stone" || rawMaterial === "sandstone") primaryMaterialKind = "sandstone";

  // Massing sections: vertical separation, cantilevers, setbacks, shadow reveals
  const floors = Math.max(1, input.floorCount);
  const plinthHeight =
    styleFamily === "modern_luxury"
      ? 0.45 + rng() * 0.25
      : styleFamily === "traditional_indian" || styleFamily === "traditional_historic"
        ? 0.35 + rng() * 0.25
        : 0.25 + rng() * 0.2;

  const sections: BuildingSectionSpec[] = [];
  if (floors === 1) {
    sections.push({
      levelStart: 0,
      levelEnd: 1,
      scaleX: 1,
      scaleY: 1,
      offsetX: 0,
      offsetY: 0,
      materialKind: primaryMaterialKind,
      color: palette.primary,
      hasShadowReveal: false,
    });
  } else if (styleFamily === "modern_luxury") {
    // Inspired by the reference image: contrasting ground podium + cantilevered dark middle volume + stepped/accented top volume
    const split1 = Math.max(1, Math.floor(floors * 0.35));
    const split2 = floors >= 4 ? Math.max(split1 + 1, Math.floor(floors * 0.72)) : floors;
    const cantDirX = rng() < 0.5 ? 1 : -1;
    const cantDirY = rng() < 0.5 ? 1 : -1;
    const cantAmt = 0.035 + rng() * 0.035;

    sections.push({
      levelStart: 0,
      levelEnd: split1,
      scaleX: 0.96,
      scaleY: 0.96,
      offsetX: 0,
      offsetY: 0,
      materialKind: "architectural_concrete",
      color: palette.plinth,
      hasShadowReveal: true,
    });

    if (split2 > split1) {
      sections.push({
        levelStart: split1,
        levelEnd: split2,
        scaleX: 1.0 + cantAmt,
        scaleY: 0.98,
        offsetX: cantDirX * 0.35,
        offsetY: 0,
        materialKind: primaryMaterialKind,
        color: palette.primary,
        hasShadowReveal: true,
      });
    }
    if (floors > split2) {
      sections.push({
        levelStart: split2,
        levelEnd: floors,
        scaleX: 0.92,
        scaleY: 0.94,
        offsetX: -cantDirX * 0.28,
        offsetY: cantDirY * 0.18,
        materialKind: secondaryMaterialKind,
        color: palette.secondary,
        hasShadowReveal: true,
      });
    }
  } else if (styleFamily === "commercial" && floors >= 5) {
    // Podium + main shaft + stepped upper crown
    const podiumEnd = floors >= 8 ? 2 : 1;
    const crownStart = Math.max(podiumEnd + 2, floors - Math.max(1, Math.floor(floors * 0.22)));
    sections.push({
      levelStart: 0,
      levelEnd: podiumEnd,
      scaleX: 1,
      scaleY: 1,
      offsetX: 0,
      offsetY: 0,
      materialKind: "architectural_concrete",
      color: palette.plinth,
      hasShadowReveal: true,
    });
    sections.push({
      levelStart: podiumEnd,
      levelEnd: crownStart,
      scaleX: 0.95,
      scaleY: 0.95,
      offsetX: 0,
      offsetY: 0,
      materialKind: primaryMaterialKind,
      color: palette.primary,
      hasShadowReveal: true,
    });
    if (floors > crownStart) {
      sections.push({
        levelStart: crownStart,
        levelEnd: floors,
        scaleX: 0.86,
        scaleY: 0.86,
        offsetX: 0,
        offsetY: 0,
        materialKind: secondaryMaterialKind,
        color: palette.secondary,
        hasShadowReveal: true,
      });
    }
  } else if (floors >= 3 && rng() < 0.45) {
    // Subtle ground floor base + upper residential volume with slight reveal
    sections.push({
      levelStart: 0,
      levelEnd: 1,
      scaleX: 1,
      scaleY: 1,
      offsetX: 0,
      offsetY: 0,
      materialKind: secondaryMaterialKind,
      color: palette.secondary,
      hasShadowReveal: true,
    });
    sections.push({
      levelStart: 1,
      levelEnd: floors,
      scaleX: styleFamily === "traditional_indian" ? 1.02 : 0.98,
      scaleY: styleFamily === "traditional_indian" ? 1.02 : 0.98,
      offsetX: 0,
      offsetY: 0,
      materialKind: primaryMaterialKind,
      color: palette.primary,
      hasShadowReveal: false,
    });
  } else {
    sections.push({
      levelStart: 0,
      levelEnd: floors,
      scaleX: 1,
      scaleY: 1,
      offsetX: 0,
      offsetY: 0,
      materialKind: primaryMaterialKind,
      color: palette.primary,
      hasShadowReveal: false,
    });
  }

  // Facade configuration
  const windowPattern: WindowPattern =
    styleFamily === "modern_luxury"
      ? "luxury_panoramic"
      : styleFamily === "commercial"
        ? rng() < 0.65
          ? "curtain_wall"
          : "ribbon_bands"
        : styleFamily === "traditional_indian"
          ? "indian_chajja"
          : styleFamily === "traditional_historic"
            ? "tall_arched"
            : styleFamily === "industrial"
              ? "clerestory"
              : rng() < 0.35
                ? "ribbon_bands"
                : "punched_grid";

  const typicalFloorHeight = input.heightMeters / floors;
  const groundFloorHeight =
    styleFamily === "commercial" || (styleFamily === "traditional_indian" && rng() < 0.35)
      ? Math.min(typicalFloorHeight * 1.25, 4.2)
      : typicalFloorHeight;

  const windowHeight = clamp(
    windowPattern === "luxury_panoramic" || windowPattern === "curtain_wall"
      ? typicalFloorHeight * 0.72
      : windowPattern === "clerestory"
        ? typicalFloorHeight * 0.32
        : typicalFloorHeight * 0.54,
    0.75,
    2.5
  );

  const windowWidth =
    windowPattern === "luxury_panoramic"
      ? 1.9 + rng() * 0.7
      : windowPattern === "curtain_wall" || windowPattern === "ribbon_bands"
        ? 1.6 + rng() * 0.5
        : windowPattern === "clerestory"
          ? 2.2
          : windowPattern === "tall_arched"
            ? 0.95 + rng() * 0.25
            : 1.15 + rng() * 0.4;

  const baySpacing =
    windowPattern === "curtain_wall"
      ? windowWidth + 0.32
      : windowPattern === "luxury_panoramic"
        ? windowWidth + 0.65
        : windowPattern === "clerestory"
          ? 3.4
          : windowWidth + 0.9 + rng() * 0.6;

  const balconyStyle: BalconyStyle =
    styleFamily === "industrial"
      ? "none"
      : styleFamily === "modern_luxury"
        ? "glass_rail"
        : styleFamily === "traditional_indian"
          ? "masonry_indian"
          : styleFamily === "commercial"
            ? rng() < 0.2
              ? "glass_rail"
              : "none"
            : rng() < 0.55
              ? "metal_picket"
              : "glass_rail";

  const balconyProbability =
    balconyStyle === "none"
      ? 0
      : styleFamily === "modern_luxury"
        ? 0.42
        : styleFamily === "traditional_indian"
          ? 0.36
          : styleFamily === "contemporary_residential"
            ? 0.32
            : 0.12;

  // Roof selection (respect OSM roof:shape if present)
  const osmRoofShape = (tags["roof:shape"] || "").toLowerCase();
  let roofType: RoofType = "flat_parapet";
  if (osmRoofShape === "gabled") roofType = "sloped_gable";
  else if (osmRoofShape === "hipped" || osmRoofShape === "pyramidal") roofType = "sloped_hip";
  else if (osmRoofShape === "flat") roofType = "flat_parapet";
  else if (styleFamily === "industrial") roofType = "metal_industrial";
  else if (styleFamily === "traditional_historic") {
    roofType = floors <= 4 ? (rng() < 0.5 ? "sloped_hip" : "sloped_gable") : "flat_parapet";
  } else if (styleFamily === "modern_luxury") {
    roofType = rng() < 0.48 ? "terrace_garden" : "flat_parapet";
  } else if (styleFamily === "commercial") {
    roofType = floors >= 6 ? "stepped_crown" : "flat_parapet";
  } else if (styleFamily === "traditional_indian") {
    roofType = floors <= 2 && rng() < 0.28 ? "sloped_hip" : "flat_parapet";
  } else {
    roofType = floors <= 3 && rng() < 0.42 ? "sloped_hip" : "flat_parapet";
  }

  const isFlatRoof =
    roofType === "flat_parapet" ||
    roofType === "terrace_garden" ||
    roofType === "stepped_crown";

  return {
    seed,
    styleFamily,
    styleLabel: getStyleDisplayName(styleFamily),
    regionProfile,
    styleSource,
    palette,
    primaryMaterialKind,
    secondaryMaterialKind,
    plinthHeight,
    groundFloorHeight,
    typicalFloorHeight,
    sections,
    facade: {
      windowPattern,
      windowWidth,
      windowHeight,
      sillHeight:
        windowPattern === "luxury_panoramic" || windowPattern === "curtain_wall"
          ? typicalFloorHeight * 0.14
          : windowPattern === "clerestory"
            ? typicalFloorHeight * 0.56
            : typicalFloorHeight * 0.28,
      baySpacing,
      recessDepth: styleFamily === "commercial" ? 0.08 : 0.16,
      hasFrames: true,
      hasSunshades:
        styleFamily === "traditional_indian" ||
        (styleFamily === "contemporary_residential" && rng() < 0.38) ||
        (styleFamily === "modern_luxury" && rng() < 0.45),
      hasVerticalFins:
        (styleFamily === "commercial" && rng() < 0.55) ||
        (styleFamily === "modern_luxury" && rng() < 0.5),
      finSpacing: baySpacing * (rng() < 0.5 ? 1 : 2),
      balconyProbability,
      balconyDepth: styleFamily === "modern_luxury" ? 1.15 : 0.85,
      balconyStyle,
      hasGroundStorefront:
        styleFamily === "commercial" ||
        (styleFamily === "traditional_indian" && floors >= 3 && rng() < 0.45),
      hasEntranceCanopy:
        styleFamily !== "industrial" && (floors >= 2 || rng() < 0.65),
      hasCompoundWall:
        regionProfile === "indian_urban" &&
        styleFamily === "traditional_indian" &&
        floors <= 4 &&
        input.footprintAreaSqM < 450 &&
        rng() < 0.65,
      litWindowRatio:
        styleFamily === "modern_luxury"
          ? 0.52
          : styleFamily === "commercial"
            ? 0.48
            : 0.4,
    },
    roof: {
      roofType,
      roofPitch: roofType === "metal_industrial" ? 0.16 : 0.34,
      parapetHeight: isFlatRoof ? 0.38 + rng() * 0.32 : 0,
      overhang: roofType === "sloped_hip" || roofType === "sloped_gable" ? 0.42 : 0.08,
      hasSolarPanels:
        isFlatRoof &&
        input.footprintAreaSqM > 80 &&
        (styleFamily === "modern_luxury" || styleFamily === "commercial" || rng() < 0.25),
      hasWaterTank:
        isFlatRoof &&
        ((regionProfile === "indian_urban" && styleFamily !== "commercial" && rng() < 0.72) ||
          (styleFamily === "contemporary_residential" && rng() < 0.25)),
      hasHvac:
        isFlatRoof &&
        ((styleFamily === "commercial" && rng() < 0.82) ||
          (styleFamily === "industrial" && rng() < 0.65) ||
          (floors >= 4 && rng() < 0.45)),
      hasSkylight:
        isFlatRoof &&
        ((styleFamily === "modern_luxury" && rng() < 0.45) ||
          (styleFamily === "industrial" && rng() < 0.35)),
      hasRooftopGarden:
        roofType === "terrace_garden" ||
        (styleFamily === "modern_luxury" && isFlatRoof && rng() < 0.4),
    },
  };
}
