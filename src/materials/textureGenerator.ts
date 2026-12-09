import * as THREE from "three";

/**
 * Deterministic procedural canvas-based PBR texture generator.
 * Produces paired albedo + bump/roughness textures without external asset downloads.
 */

export interface TexturePair {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

const textureCache = new Map<string, THREE.CanvasTexture>();
const pairCache = new Map<string, TexturePair>();

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createDataCanvas(
  width: number,
  height: number,
  isColorMap: boolean,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): THREE.CanvasTexture {
  if (typeof document === "undefined") {
    return new THREE.CanvasTexture(null as unknown as HTMLCanvasElement);
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    draw(ctx, width, height);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  if (isColorMap && "SRGBColorSpace" in THREE) {
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  return texture;
}

function createNeutralPair(
  key: string,
  width: number,
  height: number,
  repeat: [number, number],
  drawAlbedo: (ctx: CanvasRenderingContext2D, w: number, h: number, rng: () => number) => void,
  drawBump: (ctx: CanvasRenderingContext2D, w: number, h: number, rng: () => number) => void,
  seed = 1337
): TexturePair {
  if (pairCache.has(key)) return pairCache.get(key)!;

  const map = createDataCanvas(width, height, true, (ctx, w, h) => {
    drawAlbedo(ctx, w, h, createRng(seed));
  });
  const bumpMap = createDataCanvas(width, height, false, (ctx, w, h) => {
    drawBump(ctx, w, h, createRng(seed));
  });

  map.repeat.set(repeat[0], repeat[1]);
  bumpMap.repeat.set(repeat[0], repeat[1]);

  const pair = { map, bumpMap };
  pairCache.set(key, pair);
  return pair;
}

/**
 * Architectural Wood Plank Texture (floors, interior surfaces)
 */
export function getWoodFloorTexture(): THREE.CanvasTexture {
  const key = "wood_floor";
  if (textureCache.has(key)) return textureCache.get(key)!;

  const rng = createRng(401);
  const texture = createDataCanvas(512, 512, true, (ctx, w, h) => {
    ctx.fillStyle = "#b48a5f";
    ctx.fillRect(0, 0, w, h);

    const plankCount = 16;
    const plankHeight = h / plankCount;

    for (let i = 0; i < plankCount; i++) {
      const y = i * plankHeight;
      const toneVariation = (rng() - 0.5) * 24;
      const r = Math.min(255, Math.max(0, 174 + toneVariation));
      const g = Math.min(255, Math.max(0, 130 + toneVariation * 0.9));
      const b = Math.min(255, Math.max(0, 86 + toneVariation * 0.7));
      ctx.fillStyle = `rgb(${r | 0}, ${g | 0}, ${b | 0})`;
      ctx.fillRect(0, y, w, plankHeight - 1.5);

      ctx.strokeStyle = "rgba(75, 45, 20, 0.14)";
      ctx.lineWidth = 1;
      for (let gIdx = 0; gIdx < 5; gIdx++) {
        const gy = y + rng() * plankHeight;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(
          w * 0.3,
          gy + (rng() - 0.5) * 4,
          w * 0.7,
          gy + (rng() - 0.5) * 4,
          w,
          gy
        );
        ctx.stroke();
      }

      ctx.fillStyle = "rgba(40, 20, 10, 0.35)";
      ctx.fillRect(0, y + plankHeight - 1.5, w, 1.5);
    }
  });

  texture.repeat.set(2, 2);
  textureCache.set(key, texture);
  return texture;
}

/**
 * Concrete Texture (backwards compatible single-map API)
 */
export function getConcreteTexture(): THREE.CanvasTexture {
  return getConcreteTexturePair().map;
}

/**
 * Neutral precast/board-formed architectural concrete pair (tintable via material.color)
 */
export function getConcreteTexturePair(): TexturePair {
  return createNeutralPair(
    "pair_concrete",
    256,
    256,
    [0.52, 0.52],
    (ctx, w, h, rng) => {
      ctx.fillStyle = "#e3e5e8";
      ctx.fillRect(0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;
      for (let i = 0; i < data.length; i += 4) {
        const n = (rng() - 0.5) * 22;
        data[i] = Math.min(255, Math.max(0, data[i] + n));
        data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + n));
        data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + n));
      }
      ctx.putImageData(imgData, 0, 0);

      ctx.strokeStyle = "rgba(40, 45, 55, 0.16)";
      ctx.lineWidth = 2;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();
    },
    (ctx, w, h, rng) => {
      ctx.fillStyle = "#888888";
      ctx.fillRect(0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;
      for (let i = 0; i < data.length; i += 4) {
        const n = (rng() - 0.5) * 34;
        const v = Math.min(255, Math.max(0, 140 + n));
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
      }
      ctx.putImageData(imgData, 0, 0);
      ctx.strokeStyle = "#303030";
      ctx.lineWidth = 2;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();
    },
    701
  );
}

/**
 * Legacy warm brick texture
 */
export function getBrickTexture(): THREE.CanvasTexture {
  const key = "brick";
  if (textureCache.has(key)) return textureCache.get(key)!;

  const rng = createRng(882);
  const texture = createDataCanvas(512, 512, true, (ctx, w, h) => {
    ctx.fillStyle = "#d0cdc7";
    ctx.fillRect(0, 0, w, h);

    const rows = 32;
    const cols = 16;
    const rowH = h / rows;
    const colW = w / cols;
    const mortar = 2;

    for (let r = 0; r < rows; r++) {
      const y = r * rowH;
      const offset = (r % 2) * (colW / 2);
      for (let c = -1; c < cols + 1; c++) {
        const x = c * colW + offset;
        const toneVar = (rng() - 0.5) * 30;
        const red = Math.min(255, Math.max(0, 190 + toneVar));
        const green = Math.min(255, Math.max(0, 90 + toneVar * 0.6));
        const blue = Math.min(255, Math.max(0, 68 + toneVar * 0.5));
        ctx.fillStyle = `rgb(${red | 0}, ${green | 0}, ${blue | 0})`;
        ctx.fillRect(x + mortar, y + mortar, colW - mortar * 2, rowH - mortar * 2);
      }
    }
  });

  texture.repeat.set(0.35, 0.35);
  textureCache.set(key, texture);
  return texture;
}

/**
 * Neutral tintable Brick PBR pair (color controlled by material.color)
 */
export function getBrickTexturePair(): TexturePair {
  return createNeutralPair(
    "pair_brick_neutral",
    512,
    512,
    [0.32, 0.32],
    (ctx, w, h, rng) => {
      ctx.fillStyle = "#c9c4bc";
      ctx.fillRect(0, 0, w, h);
      const rows = 32;
      const cols = 16;
      const rowH = h / rows;
      const colW = w / cols;
      const mortar = 2;
      for (let r = 0; r < rows; r++) {
        const y = r * rowH;
        const offset = (r % 2) * (colW / 2);
        for (let c = -1; c < cols + 1; c++) {
          const x = c * colW + offset;
          const v = Math.min(255, Math.max(175, 224 + (rng() - 0.5) * 34)) | 0;
          ctx.fillStyle = `rgb(${v}, ${(v * 0.97) | 0}, ${(v * 0.94) | 0})`;
          ctx.fillRect(x + mortar, y + mortar, colW - mortar * 2, rowH - mortar * 2);
        }
      }
    },
    (ctx, w, h, rng) => {
      ctx.fillStyle = "#505050";
      ctx.fillRect(0, 0, w, h);
      const rows = 32;
      const cols = 16;
      const rowH = h / rows;
      const colW = w / cols;
      const mortar = 2;
      for (let r = 0; r < rows; r++) {
        const y = r * rowH;
        const offset = (r % 2) * (colW / 2);
        for (let c = -1; c < cols + 1; c++) {
          const x = c * colW + offset;
          const v = (180 + (rng() - 0.5) * 30) | 0;
          ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
          ctx.fillRect(x + mortar, y + mortar, colW - mortar * 2, rowH - mortar * 2);
        }
      }
    },
    901
  );
}

/**
 * Ashlar sandstone / natural stone block pair
 */
export function getSandstoneTexturePair(): TexturePair {
  return createNeutralPair(
    "pair_sandstone",
    512,
    512,
    [0.25, 0.25],
    (ctx, w, h, rng) => {
      ctx.fillStyle = "#c8c2b8";
      ctx.fillRect(0, 0, w, h);
      const rows = 10;
      const rowH = h / rows;
      for (let r = 0; r < rows; r++) {
        const y = r * rowH;
        const cols = r % 2 === 0 ? 5 : 4;
        const colW = w / cols;
        const shift = (r % 2) * (colW * 0.35);
        for (let c = -1; c < cols + 1; c++) {
          const x = c * colW + shift;
          const v = Math.min(255, Math.max(195, 232 + (rng() - 0.5) * 24)) | 0;
          ctx.fillStyle = `rgb(${v}, ${(v * 0.98) | 0}, ${(v * 0.94) | 0})`;
          ctx.fillRect(x + 2, y + 2, colW - 4, rowH - 4);
        }
      }
    },
    (ctx, w, h, rng) => {
      ctx.fillStyle = "#5a5a5a";
      ctx.fillRect(0, 0, w, h);
      const rows = 10;
      const rowH = h / rows;
      for (let r = 0; r < rows; r++) {
        const y = r * rowH;
        const cols = r % 2 === 0 ? 5 : 4;
        const colW = w / cols;
        const shift = (r % 2) * (colW * 0.35);
        for (let c = -1; c < cols + 1; c++) {
          const x = c * colW + shift;
          const v = (170 + (rng() - 0.5) * 28) | 0;
          ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
          ctx.fillRect(x + 2, y + 2, colW - 4, rowH - 4);
        }
      }
    },
    915
  );
}

/**
 * Painted stucco / plaster texture pair
 */
export function getPlasterTexturePair(): TexturePair {
  return createNeutralPair(
    "pair_plaster",
    256,
    256,
    [0.35, 0.35],
    (ctx, w, h, rng) => {
      ctx.fillStyle = "#f2f2f0";
      ctx.fillRect(0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;
      for (let i = 0; i < data.length; i += 4) {
        const n = (rng() - 0.5) * 14;
        data[i] = Math.min(255, Math.max(210, data[i] + n));
        data[i + 1] = Math.min(255, Math.max(210, data[i + 1] + n));
        data[i + 2] = Math.min(255, Math.max(210, data[i + 2] + n));
      }
      ctx.putImageData(imgData, 0, 0);
    },
    (ctx, w, h, rng) => {
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;
      for (let i = 0; i < data.length; i += 4) {
        const v = Math.min(255, Math.max(0, 128 + (rng() - 0.5) * 26));
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
      }
      ctx.putImageData(imgData, 0, 0);
    },
    922
  );
}

/**
 * Dark architectural cladding / composite panel texture pair
 */
export function getCharcoalCladdingTexturePair(): TexturePair {
  return createNeutralPair(
    "pair_cladding",
    256,
    256,
    [0.3, 0.3],
    (ctx, w, h, rng) => {
      ctx.fillStyle = "#e6e8eb";
      ctx.fillRect(0, 0, w, h);
      const cols = 4;
      const rows = 8;
      const cw = w / cols;
      const rh = h / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const v = (224 + (rng() - 0.5) * 18) | 0;
          ctx.fillStyle = `rgb(${v}, ${v}, ${v + 2})`;
          ctx.fillRect(c * cw + 1, r * rh + 1, cw - 2, rh - 2);
        }
      }
    },
    (ctx, w, h) => {
      ctx.fillStyle = "#a8a8a8";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#323232";
      ctx.lineWidth = 2;
      const cols = 4;
      const rows = 8;
      for (let c = 0; c <= cols; c++) {
        ctx.beginPath();
        ctx.moveTo((c * w) / cols, 0);
        ctx.lineTo((c * w) / cols, h);
        ctx.stroke();
      }
      for (let r = 0; r <= rows; r++) {
        ctx.beginPath();
        ctx.moveTo(0, (r * h) / rows);
        ctx.lineTo(w, (r * h) / rows);
        ctx.stroke();
      }
    },
    933
  );
}

/**
 * Corrugated / ribbed metal cladding texture pair (industrial & metal roofs)
 */
export function getMetalCladdingTexturePair(): TexturePair {
  return createNeutralPair(
    "pair_metal_cladding",
    256,
    256,
    [0.45, 0.45],
    (ctx, w, h) => {
      ctx.fillStyle = "#dfe3e8";
      ctx.fillRect(0, 0, w, h);
      const ribs = 16;
      const ribW = w / ribs;
      for (let i = 0; i < ribs; i++) {
        const grad = ctx.createLinearGradient(i * ribW, 0, (i + 1) * ribW, 0);
        grad.addColorStop(0, "#cfd5dc");
        grad.addColorStop(0.5, "#f1f4f7");
        grad.addColorStop(1, "#bfc7d0");
        ctx.fillStyle = grad;
        ctx.fillRect(i * ribW, 0, ribW, h);
      }
    },
    (ctx, w, h) => {
      const ribs = 16;
      const ribW = w / ribs;
      for (let i = 0; i < ribs; i++) {
        const grad = ctx.createLinearGradient(i * ribW, 0, (i + 1) * ribW, 0);
        grad.addColorStop(0, "#404040");
        grad.addColorStop(0.5, "#e0e0e0");
        grad.addColorStop(1, "#404040");
        ctx.fillStyle = grad;
        ctx.fillRect(i * ribW, 0, ribW, h);
      }
    },
    944
  );
}

/**
 * Architectural vertical wood louver / slat texture pair
 */
export function getWoodSlatsTexturePair(): TexturePair {
  return createNeutralPair(
    "pair_wood_slats",
    256,
    256,
    [0.4, 0.4],
    (ctx, w, h, rng) => {
      ctx.fillStyle = "#5c4a38";
      ctx.fillRect(0, 0, w, h);
      const slats = 12;
      const sw = w / slats;
      for (let i = 0; i < slats; i++) {
        const v = (218 + (rng() - 0.5) * 28) | 0;
        ctx.fillStyle = `rgb(${v}, ${(v * 0.92) | 0}, ${(v * 0.84) | 0})`;
        ctx.fillRect(i * sw + 2, 0, sw - 4, h);
      }
    },
    (ctx, w, h) => {
      ctx.fillStyle = "#303030";
      ctx.fillRect(0, 0, w, h);
      const slats = 12;
      const sw = w / slats;
      ctx.fillStyle = "#d8d8d8";
      for (let i = 0; i < slats; i++) {
        ctx.fillRect(i * sw + 2, 0, sw - 4, h);
      }
    },
    955
  );
}

/**
 * Roof tile texture pair (sloped terracotta/slate roofs)
 */
export function getRoofTileTexturePair(): TexturePair {
  return createNeutralPair(
    "pair_roof_tile",
    256,
    256,
    [0.5, 0.5],
    (ctx, w, h, rng) => {
      ctx.fillStyle = "#c2beb8";
      ctx.fillRect(0, 0, w, h);
      const rows = 12;
      const cols = 12;
      const rh = h / rows;
      const cw = w / cols;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const v = (212 + (rng() - 0.5) * 26) | 0;
          ctx.fillStyle = `rgb(${v}, ${(v * 0.96) | 0}, ${(v * 0.93) | 0})`;
          ctx.fillRect(c * cw + 1, r * rh + 1.5, cw - 2, rh - 3);
        }
      }
    },
    (ctx, w, h) => {
      ctx.fillStyle = "#454545";
      ctx.fillRect(0, 0, w, h);
      const rows = 12;
      const cols = 12;
      const rh = h / rows;
      const cw = w / cols;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const grad = ctx.createLinearGradient(0, r * rh, 0, (r + 1) * rh);
          grad.addColorStop(0, "#707070");
          grad.addColorStop(1, "#e8e8e8");
          ctx.fillStyle = grad;
          ctx.fillRect(c * cw + 1, r * rh + 1, cw - 2, rh - 2);
        }
      }
    },
    966
  );
}

/**
 * Asphalt road texture pair
 */
export function getAsphaltTexturePair(): TexturePair {
  return createNeutralPair(
    "pair_asphalt",
    256,
    256,
    [0.2, 0.2],
    (ctx, w, h, rng) => {
      ctx.fillStyle = "#2b313a";
      ctx.fillRect(0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;
      for (let i = 0; i < data.length; i += 4) {
        const grain = (rng() - 0.5) * 26;
        data[i] = Math.min(255, Math.max(0, data[i] + grain));
        data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + grain));
        data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + grain));
      }
      ctx.putImageData(imgData, 0, 0);
    },
    (ctx, w, h, rng) => {
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;
      for (let i = 0; i < data.length; i += 4) {
        const v = Math.min(255, Math.max(0, 128 + (rng() - 0.5) * 65));
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
      }
      ctx.putImageData(imgData, 0, 0);
    },
    977
  );
}

/**
 * Sidewalk concrete slab & paver texture pair
 */
export function getSidewalkPaverTexturePair(): TexturePair {
  return createNeutralPair(
    "pair_sidewalk",
    256,
    256,
    [0.4, 0.4],
    (ctx, w, h, rng) => {
      ctx.fillStyle = "#b9c0c8";
      ctx.fillRect(0, 0, w, h);
      const cells = 4;
      const size = w / cells;
      for (let r = 0; r < cells; r++) {
        for (let c = 0; c < cells; c++) {
          const v = (186 + (rng() - 0.5) * 14) | 0;
          ctx.fillStyle = `rgb(${v}, ${v + 4}, ${v + 9})`;
          ctx.fillRect(c * size + 1.5, r * size + 1.5, size - 3, size - 3);
        }
      }
    },
    (ctx, w, h) => {
      ctx.fillStyle = "#c8c8c8";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#444444";
      ctx.lineWidth = 3;
      const cells = 4;
      const size = w / cells;
      for (let i = 0; i <= cells; i++) {
        ctx.beginPath();
        ctx.moveTo(i * size, 0);
        ctx.lineTo(i * size, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, i * size);
        ctx.lineTo(w, i * size);
        ctx.stroke();
      }
    },
    988
  );
}

/**
 * Subtle water ripple bump map
 */
export function getWaterRippleTexture(): THREE.CanvasTexture {
  const key = "water_ripple";
  if (textureCache.has(key)) return textureCache.get(key)!;

  const rng = createRng(991);
  const tex = createDataCanvas(256, 256, false, (ctx, w, h) => {
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 6) {
      ctx.strokeStyle = `rgba(220,220,220,${0.12 + rng() * 0.14})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= w; x += 32) {
        ctx.lineTo(x, y + Math.sin(x * 0.08 + y * 0.15) * 2.5);
      }
      ctx.stroke();
    }
  });
  tex.repeat.set(0.18, 0.18);
  textureCache.set(key, tex);
  return tex;
}

/**
 * Modern Window / Facade Grid Texture for commercial and office buildings
 */
export function getWindowGridTexture(windowTint = "#7dd3fc"): THREE.CanvasTexture {
  const key = `window_grid_${windowTint}`;
  if (textureCache.has(key)) return textureCache.get(key)!;

  const rng = createRng(555);
  const texture = createDataCanvas(256, 256, true, (ctx, w, h) => {
    ctx.fillStyle = "#232b38";
    ctx.fillRect(0, 0, w, h);

    const cols = 4;
    const rows = 4;
    const paneW = w / cols;
    const paneH = h / rows;
    const frame = 4;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const px = c * paneW + frame;
        const py = r * paneH + frame;
        const pw = paneW - frame * 2;
        const ph = paneH - frame * 2;

        const shade = rng();
        const grad = ctx.createLinearGradient(px, py, px + pw, py + ph);
        grad.addColorStop(0, shade > 0.72 ? "#d7e3ee" : windowTint);
        grad.addColorStop(0.55, "#466882");
        grad.addColorStop(1, "#1e3244");

        ctx.fillStyle = grad;
        ctx.fillRect(px, py, pw, ph);

        ctx.fillStyle = "rgba(255,255,255,0.16)";
        ctx.fillRect(px + 2, py + 2, pw - 4, ph * 0.18);
      }
    }
  });

  texture.repeat.set(0.35, 0.35);
  textureCache.set(key, texture);
  return texture;
}

/**
 * Clean disposal helper for memory management
 */
export function disposeGeneratedTextures(): void {
  for (const texture of textureCache.values()) {
    texture.dispose();
  }
  textureCache.clear();
  for (const pair of pairCache.values()) {
    pair.map.dispose();
    pair.bumpMap.dispose();
  }
  pairCache.clear();
}
