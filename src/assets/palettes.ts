import * as THREE from 'three';

/**
 * Skyrift HD-2D Golden-Hour procedural pixel-art palettes, lighting presets,
 * and crisp NearestFilter DataTextures (16x16 & 32x32).
 *
 * Conventions (shared across src/assets):
 *  - Y is up, the ground plane is XZ, the playable island top sits at y = 0.
 *  - Characters/mobs are grounded with feet at y = 0 and face +Z.
 *  - Dock positions are given as (x, z): Skiff Dock (0, -13), Return Beacon (0, -18).
 *
 * All textures are generated from raw RGBA bytes (no DOM <canvas>), so they work
 * identically in the browser and in Node/Vitest.
 */

export type Hex = number;

// ---------------------------------------------------------------------------
// Palettes
// ---------------------------------------------------------------------------

/** Bright, cozy Sky-Haven hub palette (HD-2D Golden-Hour). */
export const SKY_HAVEN_PALETTE = {
  grassLight: 0x9ec95a,
  grass: 0x76a844,
  grassDark: 0x558336,
  grassDeep: 0x3b632c,
  flowerWhite: 0xfff5d6,
  flowerPink: 0xf498b8,

  sandstoneLight: 0xf0d9ab,
  sandstone: 0xdab982,
  sandstoneDark: 0xb9945f,
  sandstoneMortar: 0x8f6f4c,

  timberLight: 0xc2854d,
  timber: 0x8e5932,
  timberDark: 0x5d3820,
  timberDeep: 0x3e2416,

  plasterLight: 0xf5ead2,
  plaster: 0xe6d4b3,
  plasterShade: 0xcbb48e,

  shingleLight: 0xa65a44,
  shingle: 0x874536,
  shingleDark: 0x66332c,
  shingleOutline: 0x452222,

  awningRed: 0xd9453a,
  awningRedDark: 0xb0322b,
  awningBlue: 0x5478d4,
  awningBlueDark: 0x3d5ba8,
  awningCream: 0xf7eed8,
  awningCreamShade: 0xdfd0b4,

  lanternAmber: 0xffc24a,
  lanternGlow: 0xfff0a8,
  lanternIron: 0x3b3847,

  rockLight: 0xa9bdd6,
  rock: 0x8299ba,
  rockMid: 0x657ca0,
  rockDark: 0x4c6084,
  rockDeep: 0x384666,

  skyBlue: 0x8fd3ff,
  cloudWhite: 0xfff4e0,
  cloudShade: 0xdfcce0,
  cloudDeep: 0xb5a6cc,

  sailCream: 0xfff2d8,
  sailStripe: 0x5478d4,
  portalGlow: 0x7fe3ff,
  forgeEmber: 0xff7a2a,
  forgeBrick: 0xb0543b,
  forgeBrickDark: 0x7d3729,
  forgeMetal: 0x6d7480,
  forgeMetalLight: 0xa3abb8,
  alchemyTurquoise: 0x4fe0d0,
  alchemyRoof: 0x5b6fd6,
  leafLight: 0x8ec950,
  leaf: 0x60a33b,
  leafDark: 0x3e752c,
} as const;

/** Vibrant golden Sunbloom tide palette. */
export const SUNBLOOM_PALETTE = {
  mesaLight: 0x88cf5b,
  mesa: 0x58ab45,
  mesaDark: 0x3a8236,
  mesaDeep: 0x265c2b,

  goldLight: 0xffe08a,
  gold: 0xf2c14e,
  goldDark: 0xd19a32,
  goldDeep: 0xa5721f,

  ruinLight: 0xf4d68c,
  ruin: 0xdcb25c,
  ruinDark: 0xb2843c,
  ruinCrack: 0x7d5928,

  amberLight: 0xffd36b,
  amber: 0xffb02e,
  amberDeep: 0xe07f12,
  amberGlow: 0xfff3b0,

  mossLight: 0xa6e85e,
  moss: 0x74cc45,
  mossDark: 0x4a9c32,
  spriteEye: 0xfff06a,
  spriteEyeDark: 0x2b2a1a,

  quartzLight: 0xf4f1ea,
  quartz: 0xd8d2c6,
  quartzDark: 0xa9a295,
  golemStone: 0x8d8478,
  golemStoneDark: 0x655e55,

  earthLight: 0xd9a85a,
  earth: 0xb9853f,
  earthDark: 0x8f6230,
  earthDeep: 0x66441f,

  cliffLight: 0xe6c178,
  cliff: 0xc2954e,
  cliffDark: 0x946c36,

  cloudCream: 0xfff3d4,
  cloudGold: 0xffdfa0,
  cloudGoldShade: 0xe6bc78,
  beaconTeal: 0x5ff0d8,
} as const;

// ---------------------------------------------------------------------------
// HD-2D Golden-Hour Lighting Presets
// ---------------------------------------------------------------------------

export interface LightingPreset {
  sunColor: Hex;
  sunIntensity: number;
  sunPosition: { x: number; y: number; z: number };
  hemiSkyColor: Hex;
  hemiGroundColor: Hex;
  hemiIntensity: number;
  ambientColor: Hex;
  ambientIntensity: number;
  skyColor: Hex;
  fogColor: Hex;
  fogNear: number;
  fogFar: number;
  shadowBias: number;
  shadowNormalBias: number;
}

const LIGHTING_PRESETS: Record<'haven' | 'sunbloom', LightingPreset> = {
  haven: {
    sunColor: 0xffcc7a,
    sunIntensity: 2.35,
    sunPosition: { x: 26, y: 18, z: 16 },
    hemiSkyColor: 0x93b0e8,
    hemiGroundColor: 0x3f3366,
    hemiIntensity: 1.05,
    ambientColor: 0x5e568f,
    ambientIntensity: 0.36,
    skyColor: 0xdba97c,
    fogColor: 0xe6bd8a,
    fogNear: 58,
    fogFar: 210,
    shadowBias: -0.0005,
    shadowNormalBias: 0.04,
  },
  sunbloom: {
    sunColor: 0xffda78,
    sunIntensity: 2.55,
    sunPosition: { x: 28, y: 21, z: 18 },
    hemiSkyColor: 0xa0c2ee,
    hemiGroundColor: 0x4c3a62,
    hemiIntensity: 1.0,
    ambientColor: 0x6b5d88,
    ambientIntensity: 0.34,
    skyColor: 0xe4b572,
    fogColor: 0xf0c97e,
    fogNear: 64,
    fogFar: 230,
    shadowBias: -0.0005,
    shadowNormalBias: 0.04,
  },
};

/**
 * Recommended HD-2D Golden-Hour lighting preset for Kel's Three.js scene:
 * warm low-angle directional sunlight + cool indigo-violet hemisphere shadow fill
 * + warm golden atmospheric fog. Returns a fresh clone so callers can tweak safely.
 */
export function getLightingPreset(tide: 'haven' | 'sunbloom'): LightingPreset {
  const p = LIGHTING_PRESETS[tide];
  return {
    ...p,
    sunPosition: { ...p.sunPosition },
  };
}

export type HeroClassId = 'sky_knight' | 'gale_tamer' | 'runesmith' | 'tide_weaver';

export interface ClassPalette {
  primary: Hex;
  primaryDark: Hex;
  secondary: Hex;
  accent: Hex;
  trim: Hex;
  skin: Hex;
  skinShade: Hex;
  hair: Hex;
  metal: Hex;
  metalLight: Hex;
  glow: Hex;
  leather: Hex;
}

export const CLASS_PALETTES: Record<HeroClassId, ClassPalette> = {
  sky_knight: {
    primary: 0x3f7fe0,
    primaryDark: 0x2a57a8,
    secondary: 0xdfe8f5,
    accent: 0xf2c14e,
    trim: 0xffe08a,
    skin: 0xf6c89a,
    skinShade: 0xd9a274,
    hair: 0x6b4426,
    metal: 0xb9c6d8,
    metalLight: 0xe8eef7,
    glow: 0x8fd3ff,
    leather: 0x6e4526,
  },
  gale_tamer: {
    primary: 0x2fa88a,
    primaryDark: 0x1d7563,
    secondary: 0x7fd6b8,
    accent: 0xf4e3b2,
    trim: 0xe8f7ef,
    skin: 0xf2c49a,
    skinShade: 0xd29c70,
    hair: 0x8a4f2a,
    metal: 0x9fb3a8,
    metalLight: 0xd6e4dc,
    glow: 0xb8ffe6,
    leather: 0x7a5230,
  },
  runesmith: {
    primary: 0xc46a3a,
    primaryDark: 0x8c4524,
    secondary: 0xd9a05b,
    accent: 0xb08a4a,
    trim: 0xe8c27a,
    skin: 0xe8b488,
    skinShade: 0xc48c62,
    hair: 0x3a2a22,
    metal: 0x8a6a3a,
    metalLight: 0xd8b46a,
    glow: 0x4fe8ff,
    leather: 0x5a3a22,
  },
  tide_weaver: {
    primary: 0x5a3fb0,
    primaryDark: 0x3b2878,
    secondary: 0x8a6fe0,
    accent: 0xc9a6ff,
    trim: 0xf0d878,
    skin: 0xf4c8a4,
    skinShade: 0xd4a07c,
    hair: 0x2a2240,
    metal: 0x7a6aa8,
    metalLight: 0xc8b8f0,
    glow: 0x7ff0ff,
    leather: 0x4a3458,
  },
};

/** Combat VFX + deployable accent colors. */
export const VFX_PALETTE = {
  hitFlash: 0xffffff,
  telegraph: 0xff5a3c,
  telegraphWarn: 0xffb02e,
  heal: 0x6cf29a,
  healGlow: 0xc8ffd8,
  arc: 0x4fe8ff,
  arcCore: 0xe8ffff,
  shield: 0x6fb4ff,
  bannerAzure: 0x3f7fe0,
  bannerGold: 0xf2c14e,
  sunstone: 0xffc23a,
  sunstoneCore: 0xfff4b8,
  mote: 0xffe58a,
  contactShadow: 0x1a2238,
} as const;

// ---------------------------------------------------------------------------
// Texture helpers
// ---------------------------------------------------------------------------

export interface PixelTextureOptions {
  /** Horizontal repeat in tiles (default 1). */
  repeatX?: number;
  /** Vertical repeat in tiles (default 1). */
  repeatY?: number;
  /** Wrap mode; defaults to RepeatWrapping so tiled surfaces work. */
  wrap?: THREE.Wrapping;
}

const textureCache = new Map<string, THREE.DataTexture>();

function hexToRgb(hex: Hex): [number, number, number] {
  return [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff];
}

/** Apply the crisp pixel-art sampling settings every Skyrift texture must use. */
export function applyPixelTextureSettings(texture: THREE.Texture): void {
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
}

/**
 * Build a crisp pixel-art DataTexture from a 2D pattern.
 *
 * `pattern` is an array of equal-length strings (rows, top to bottom). Each
 * character is looked up in `palette`; '.' or ' ' means transparent.
 * Palette values may be a hex number or an [r,g,b] / [r,g,b,a] tuple (0-255).
 *
 * Results are cached by pattern + palette + options, so repeated calls return
 * the same texture instance (no GPU leaks). Treat returned textures as shared
 * and do not mutate them.
 */
export function createPixelTexture(
  pattern: readonly string[],
  palette: Record<string, Hex | readonly number[]>,
  options: PixelTextureOptions = {},
): THREE.DataTexture {
  const height = pattern.length;
  const width = height > 0 ? pattern[0].length : 0;
  if (width === 0 || height === 0) {
    throw new Error('createPixelTexture: pattern must be a non-empty 2D grid');
  }
  const key = JSON.stringify([pattern, palette, options.repeatX ?? 1, options.repeatY ?? 1, options.wrap ?? null]);
  const cached = textureCache.get(key);
  if (cached) return cached;

  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = pattern[y];
    if (row.length !== width) {
      throw new Error(`createPixelTexture: row ${y} has length ${row.length}, expected ${width}`);
    }
    for (let x = 0; x < width; x++) {
      const ch = row[x];
      const i = (y * width + x) * 4;
      if (ch === '.' || ch === ' ') {
        data[i] = 0; data[i + 1] = 0; data[i + 2] = 0; data[i + 3] = 0;
        continue;
      }
      const entry = palette[ch];
      if (entry === undefined) {
        throw new Error(`createPixelTexture: no palette entry for '${ch}'`);
      }
      if (typeof entry === 'number') {
        const [r, g, b] = hexToRgb(entry);
        data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
      } else {
        data[i] = entry[0] ?? 0;
        data[i + 1] = entry[1] ?? 0;
        data[i + 2] = entry[2] ?? 0;
        data[i + 3] = entry[3] ?? 255;
      }
    }
  }

  return makeDataTexture(data, width, height, key, options);
}

function makeDataTexture(
  data: Uint8Array,
  width: number,
  height: number,
  cacheKey: string,
  options: PixelTextureOptions = {},
): THREE.DataTexture {
  const cached = textureCache.get(cacheKey);
  if (cached) return cached;

  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  const wrap = options.wrap ?? THREE.RepeatWrapping;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.repeat.set(options.repeatX ?? 1, options.repeatY ?? 1);
  tex.flipY = true;
  applyPixelTextureSettings(tex);
  textureCache.set(cacheKey, tex);
  return tex;
}

export function getPixelTextureCacheSize(): number {
  return textureCache.size;
}

export function disposePixelTextureCache(): void {
  for (const tex of textureCache.values()) tex.dispose();
  textureCache.clear();
}

// ---------------------------------------------------------------------------
// Deterministic procedural pixel-art canvas helper (headless, no DOM)
// ---------------------------------------------------------------------------

function hash2(x: number, y: number, seed: number): number {
  let n = Math.imul(x + 37, 374761393) + Math.imul(y + 91, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function buildProceduralTexture(
  cacheKey: string,
  width: number,
  height: number,
  pixelFn: (x: number, y: number, w: number, h: number) => Hex,
  options: PixelTextureOptions = {},
): THREE.DataTexture {
  const existing = textureCache.get(cacheKey);
  if (existing) return existing;
  const name = cacheKey.startsWith("named:") ? (cacheKey.slice(6) as PixelTextureName) : undefined;
  const profile = name ? PIXEL_MATERIAL_PROFILES[name] : undefined;
  const noiseAmp = profile?.pixelNoise ?? 0;
  const noiseSeed = name ? name.split("").reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 17) : 131;

  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const hex = pixelFn(x, y, width, height);
      const [r, g, b] = hexToRgb(hex);
      let dr = 0;
      let dg = 0;
      let db = 0;
      if (noiseAmp > 0) {
        // Subtle tactile pixel-aligned micro-grain (warm-biased luminance grit)
        const n = (hash2(x, y, noiseSeed) - 0.5) * 2 * noiseAmp;
        const chroma = (hash2(x, y, noiseSeed + 79) - 0.5) * noiseAmp * 0.35;
        dr = n + chroma;
        dg = n;
        db = n - chroma * 0.6;
      }
      const i = (y * width + x) * 4;
      data[i] = clampByte(r + dr);
      data[i + 1] = clampByte(g + dg);
      data[i + 2] = clampByte(b + db);
      data[i + 3] = 255;
    }
  }
  const tex = makeDataTexture(data, width, height, cacheKey, options);
  if (name) tex.userData.pixelTextureName = name;
  return tex;
}

// ---------------------------------------------------------------------------
// Named HD-2D procedural pixel textures (16x16 & 32x32)
// ---------------------------------------------------------------------------

export type PixelTextureName =
  | 'haven_grass'
  | 'cobblestone_plaza'
  | 'sunbloom_mesa'
  | 'sandstone'
  | 'haven_cliff'
  | 'sunbloom_cliff'
  | 'timber'
  | 'roof_shingles'
  | 'half_timber_wall'
  | 'mullioned_window'
  | 'awning_red'
  | 'awning_blue'
  | 'crate_wood'
  | 'barrel_wood'
  | 'ruin_stone'
  | 'amber_crystal'
  | 'forge_brick'
  | 'forge_metal'
  | 'leaf_canopy'
  | 'cloud'
  | 'sunbloom_earth'
  | 'mossy_stone'
  | 'cherry_blossom'
  | 'pine_needles'
  | 'waterfall'
  | 'pagoda_roof'
  | 'vista_rock'
  | 'airship_hull';

const TEXTURE_BUILDERS: Record<PixelTextureName, () => THREE.DataTexture> = {
  /** 32x32 painterly olive-emerald sunlit grass with golden flecks & wildflowers. */
  haven_grass: () =>
    buildProceduralTexture('named:haven_grass', 32, 32, (x, y) => {
      const n = hash2(x, y, 11);
      const clump = hash2(Math.floor(x / 3), Math.floor(y / 3), 17);
      // subtle diagonal sunlit blade strokes
      const blade = hash2((x + y) % 32, Math.floor(y / 2), 23);
      if (n > 0.985) return 0xfff3d4; // cream petal
      if (n > 0.974) return 0xd9a6f0; // tiny lavender bloom
      if (n > 0.965) return 0xf7b2c6; // soft pink petal
      if (blade > 0.82 && clump > 0.45) return 0xadc95e; // golden-green sunlit tip
      if (clump < 0.25) return n > 0.5 ? 0x517835 : 0x45692e; // mossy shade
      if (n > 0.65) return 0x89b549;
      if (n < 0.22) return 0x5f8f3b;
      return 0x73a142;
    }),

  /** 32x32 warm cobblestone & beaten dirt plaza with dappled wildflower petals. */
  cobblestone_plaza: () =>
    buildProceduralTexture('named:cobblestone_plaza', 32, 32, (x, y) => {
      // Organic dirt patch mask (low-frequency)
      const dirtPatch = hash2(Math.floor(x / 4), Math.floor(y / 4), 101);
      const n = hash2(x, y, 107);
      const n2 = hash2(x, y, 131);

      // Scattered dappled wildflower petals & sunlit pebbles
      if (n > 0.982) return 0xfff4d6; // cream petal
      if (n > 0.970) return 0xf4a8be; // dusty rose petal
      if (n > 0.960) return 0xfad26e; // warm golden petal
      if (n > 0.952) return 0xcab0e8; // soft violet petal

      // Running-bond rounded cobblestones (4x3 cells with jitter)
      const row = Math.floor(y / 4);
      const rowY = y % 4;
      const shift = (row % 2) * 3;
      const col = Math.floor(((x + shift) % 32) / 6);
      const colX = (x + shift) % 6;
      const stoneSeed = hash2(col, row, 113);

      // Dirt patches peek between cobbles for organic HD-2D town square feel
      if (dirtPatch > 0.68) {
        if (n2 > 0.72) return 0xcfa982;
        if (n2 < 0.25) return 0x9b795c;
        return 0xb89370;
      }

      const isMortar =
        rowY === 0 ||
        colX === 0 ||
        (rowY === 3 && (colX === 1 || colX === 5));
      if (isMortar) {
        return n2 > 0.55 ? 0x8a6d56 : 0x765c4a;
      }

      // Warm sandstone, dusty terracotta, and lavender-grey stone variation
      const baseColors = [0xd4b28a, 0xc7a37e, 0xd9be98, 0xb8967c, 0xc99f80];
      const base = baseColors[Math.floor(stoneSeed * baseColors.length)];
      if (rowY === 1 && colX >= 2 && colX <= 4 && n2 > 0.45) {
        // sunlit top highlight on stone
        return base === 0xb8967c ? 0xcfae94 : 0xe8cfa8;
      }
      if (rowY === 3 && n2 < 0.4) {
        return 0x9c7c63;
      }
      return base;
    }),

  /** 32x32 weathered terracotta-brown overlapping pixel-art roof shingles. */
  roof_shingles: () =>
    buildProceduralTexture('named:roof_shingles', 32, 32, (x, y) => {
      const row = Math.floor(y / 4);
      const ry = y % 4;
      const offset = (row % 2) * 2;
      const sx = (x + offset) % 4;
      const tileCol = Math.floor(((x + offset) % 32) / 4);
      const seed = hash2(tileCol, row, 211);
      const grain = hash2(x, y, 223);

      // Crisp dark outline along bottom scalloped edge & side seam
      if (ry === 3) {
        return sx === 0 || sx === 3 ? 0x3b1e20 : 0x4d2728;
      }
      if (sx === 0) {
        return 0x542c2a;
      }
      // Subtle moss fleck on weathered roof tiles
      if (seed > 0.91 && ry === 1 && grain > 0.55) {
        return 0x677c42;
      }
      // Rich burnt-sienna / weathered plum-brown tile palette
      const tones = [0x8c4738, 0x7d3d33, 0x99523f, 0x703731, 0x854337];
      const base = tones[Math.floor(seed * tones.length)];
      if (ry === 0) {
        // shadow tucked under row above
        return 0x5e2f2c;
      }
      if (ry === 1 && sx === 2 && grain > 0.35) {
        // sunlit shingle highlight
        return 0xb0634b;
      }
      return base;
    }),

  /** 32x32 half-timbered cream plaster wall with dark oak beams & diagonal braces. */
  half_timber_wall: () =>
    buildProceduralTexture('named:half_timber_wall', 32, 32, (x, y) => {
      const grain = hash2(x, y, 307);
      // Horizontal beams: top eave beam, mid floor beam, bottom sill beam
      const isTopBeam = y < 3;
      const isBottomBeam = y >= 29;
      const isMidBeam = y >= 15 && y <= 17;
      // Vertical timber posts: left, center, right
      const isPost = x < 3 || x >= 29 || (x >= 15 && x <= 16);
      // Diagonal timber braces in upper & lower panels
      const inUpperLeft = y >= 3 && y < 15 && x >= 3 && x < 15 && Math.abs((x - 3) - (y - 3)) <= 1;
      const inUpperRight = y >= 3 && y < 15 && x > 16 && x < 29 && Math.abs((28 - x) - (y - 3)) <= 1;

      if (isTopBeam || isBottomBeam || isMidBeam || isPost || inUpperLeft || inUpperRight) {
        // Dark oak wood with grain and darker bevel edges
        const isEdge =
          y === 2 || y === 17 || y === 29 || x === 2 || x === 16 || x === 29;
        if (isEdge) return 0x3b2216;
        if (grain > 0.72) return 0x6b4126;
        if (grain < 0.22) return 0x472a1a;
        return 0x58341f;
      }

      // Soft shadow cast just below horizontal timber beams
      if (y === 3 || y === 18) return 0xbca480;
      if (x === 3 || x === 17) return 0xd4be9a;

      // Warm cream stucco plaster with subtle pixel stipple
      if (grain > 0.82) return 0xf7eed8;
      if (grain < 0.18) return 0xd8c3a0;
      return 0xead9ba;
    }),

  /** 16x16 arched mullioned warm-lit window with glowing golden-amber panes. */
  mullioned_window: () =>
    buildProceduralTexture('named:mullioned_window', 16, 16, (x, y) => {
      // Arched top cutout
      const dx = x - 7.5;
      const dy = y - 5.5;
      const archDist = Math.sqrt(dx * dx + dy * dy);
      if (y < 6 && archDist > 7.2) {
        return 0xead9ba; // cream plaster surround outside arch
      }
      // Outer dark oak arch & frame
      if (
        x <= 1 || x >= 14 || y >= 14 ||
        (y < 6 && archDist > 5.8)
      ) {
        return (x + y) % 3 === 0 ? 0x3b2216 : 0x52311e;
      }
      // Inner lattice mullions (vertical center + horizontal crossbars)
      if (x === 7 || x === 8 || y === 6 || y === 10) {
        return 0x4a2c1c;
      }
      // Warm glowing amber window glass with bright sunlit/candlelit core
      const centerGlow = Math.abs(x - 7.5) < 4.5 && y >= 4 && y <= 11;
      const n = hash2(x, y, 401);
      if (centerGlow && n > 0.35) return 0xfff2b0;
      if (y <= 4) return 0xffb84a;
      return n > 0.5 ? 0xffd56b : 0xffbe4a;
    }),

  /** 16x16 crisp red-and-cream striped canvas market stall awning. */
  awning_red: () =>
    buildProceduralTexture('named:awning_red', 16, 16, (x, y) => {
      const stripe = Math.floor(x / 4) % 2; // 4px wide vertical stripes
      const weave = (x + y) % 2 === 0;
      const isScallopShadow = y >= 14;
      if (stripe === 0) {
        if (isScallopShadow) return 0x992824;
        return weave ? 0xd9453a : 0xc73b32;
      } else {
        if (isScallopShadow) return 0xd4c2a3;
        return weave ? 0xf8f0dc : 0xede0c4;
      }
    }),

  /** 16x16 crisp blue-and-cream striped canvas market stall awning. */
  awning_blue: () =>
    buildProceduralTexture('named:awning_blue', 16, 16, (x, y) => {
      const stripe = Math.floor(x / 4) % 2;
      const weave = (x + y) % 2 === 0;
      const isScallopShadow = y >= 14;
      if (stripe === 0) {
        if (isScallopShadow) return 0x344e94;
        return weave ? 0x567bd6 : 0x486bc4;
      } else {
        if (isScallopShadow) return 0xd4c2a3;
        return weave ? 0xf8f0dc : 0xede0c4;
      }
    }),

  /** 16x16 wooden crate with framed border, slats, diagonal brace & iron nails. */
  crate_wood: () =>
    buildProceduralTexture('named:crate_wood', 16, 16, (x, y) => {
      const grain = hash2(x, y, 503);
      const isBorder = x < 2 || x >= 14 || y < 2 || y >= 14;
      const isNail =
        (x === 1 || x === 14) && (y === 1 || y === 14);
      if (isNail) return 0x35323d;
      if (isBorder) {
        if (x === 0 || y === 0 || x === 15 || y === 15) return 0x4e2f1b;
        return grain > 0.5 ? 0x966035 : 0x82512c;
      }
      // Diagonal brace
      if (Math.abs(x - y) <= 1) {
        return Math.abs(x - y) === 1 ? 0x613b21 : 0x9e6739;
      }
      // Horizontal plank slats
      if (y === 6 || y === 10) return 0x4d2e1b;
      return grain > 0.6 ? 0xb57b47 : grain < 0.25 ? 0x8c5931 : 0xa36c3c;
    }),

  /** 16x16 wooden barrel staves with two dark iron hoops. */
  barrel_wood: () =>
    buildProceduralTexture('named:barrel_wood', 16, 16, (x, y) => {
      const grain = hash2(x, y, 521);
      // Two iron hoops
      if (y === 3 || y === 4 || y === 11 || y === 12) {
        if (x % 4 === 0 && (y === 3 || y === 11)) return 0x767c8a; // rivet highlight
        return y === 4 || y === 12 ? 0x2d2c36 : 0x474957;
      }
      // Vertical stave seams
      if (x % 4 === 0) return 0x4a2c19;
      if (x % 4 === 1) return grain > 0.4 ? 0xa36b3b : 0x915c31;
      return grain > 0.6 ? 0x8a562d : 0x754724;
    }),

  /** 16x16 warm weathered oak timber planks with grain & iron nails. */
  timber: () =>
    buildProceduralTexture('named:timber', 16, 16, (x, y) => {
      const grain = hash2(x, Math.floor(y / 2), 601);
      if (y % 4 === 0) return 0x4a2c1a; // plank seam
      if ((y % 4 === 2) && (x === 1 || x === 14)) return 0x3b3538; // nail
      if (y % 4 === 1) return grain > 0.5 ? 0xb37844 : 0x9e6637;
      if (grain > 0.7) return 0x965e33;
      if (grain < 0.25) return 0x6e4324;
      return 0x82512c;
    }),

  /** 16x16 warm sandstone paving blocks with crisp mortar. */
  sandstone: () =>
    buildProceduralTexture('named:sandstone', 16, 16, (x, y) => {
      const row = Math.floor(y / 4);
      const ry = y % 4;
      const sx = (x + (row % 2) * 4) % 8;
      const n = hash2(x, y, 613);
      if (ry === 0 || sx === 0) return 0x997952;
      if (ry === 1 && n > 0.35) return 0xf2ddb0;
      return n > 0.55 ? 0xe0c48e : 0xcfaa74;
    }),

  /** 16x16 Sky-Haven cool-blue layered floating rock cliffside. */
  haven_cliff: () =>
    buildProceduralTexture('named:haven_cliff', 16, 16, (x, y) => {
      const n = hash2(x, y, 631);
      const band = Math.floor((y + Math.floor(hash2(x, 0, 641) * 2)) / 4);
      if (y === 0 || y === 8) return 0x45587a;
      if (band === 0) return n > 0.5 ? 0x9fb5d1 : 0x88a0c2;
      if (band === 1) return n > 0.5 ? 0x748cb0 : 0x627a9e;
      if (band === 2) return n > 0.5 ? 0x5c7194 : 0x4b5f82;
      return n > 0.5 ? 0x485a7d : 0x384666;
    }),

  /** 32x32 dappled Sunbloom emerald-and-wildflower mesa ground. */
  sunbloom_mesa: () =>
    buildProceduralTexture('named:sunbloom_mesa', 32, 32, (x, y) => {
      const n = hash2(x, y, 701);
      const clump = hash2(Math.floor(x / 3), Math.floor(y / 3), 709);
      const blade = hash2((x + y) % 32, Math.floor(y / 2), 719);
      if (n > 0.980) return 0xffe478; // golden sunbloom petal
      if (n > 0.968) return 0xfff5d6; // cream wildflower
      if (n > 0.958) return 0xffa654; // warm marigold petal
      if (blade > 0.8 && clump > 0.45) return 0x9ad959;
      if (clump < 0.28) return n > 0.5 ? 0x3d8237 : 0x2f6b2e;
      if (n > 0.65) return 0x74bf49;
      if (n < 0.22) return 0x47913c;
      return 0x5ca844;
    }),

  /** 32x32 organic warm golden-sandstone & sunlit dust Sunbloom clearing. */
  sunbloom_earth: () =>
    buildProceduralTexture('named:sunbloom_earth', 32, 32, (x, y) => {
      const n = hash2(x, y, 733);
      const n2 = hash2(x, y, 743);
      // Smooth periodic organic wave (tileable across 32px, zero square-block grid)
      const wave =
        Math.sin((x / 32) * Math.PI * 2) * Math.cos((y / 32) * Math.PI * 2) * 0.5 +
        Math.sin(((x + y) / 32) * Math.PI * 4) * 0.25;
      if (n > 0.982) return 0xffe69c; // sunlit golden petal/pebble
      if (n > 0.968) return 0xfff3d4; // cream petal
      if (n > 0.955) return 0x9e713c; // warm stone fleck
      if (wave > 0.22) return n2 > 0.5 ? 0xdcb168 : 0xcfa158;
      if (wave < -0.22) return n2 > 0.5 ? 0xb58442 : 0xa67638;
      return n2 > 0.55 ? 0xcc9b52 : 0xbf8e48;
    }),

  /** 16x16 Sunbloom warm golden sandstone cliff strata. */
  sunbloom_cliff: () =>
    buildProceduralTexture('named:sunbloom_cliff', 16, 16, (x, y) => {
      const n = hash2(x, y, 751);
      const band = Math.floor((y + Math.floor(hash2(x, 0, 757) * 2)) / 4);
      if (y === 4 || y === 12) return 0x7d572a;
      if (band === 0) return n > 0.5 ? 0xebd088 : 0xdcb86a;
      if (band === 1) return n > 0.5 ? 0xc99c52 : 0xb58942;
      if (band === 2) return n > 0.5 ? 0xa87a3a : 0x946830;
      return n > 0.5 ? 0x855c2b : 0x6e4a22;
    }),

  /** 32x32 weathered Sunbloom carved sandstone masonry with runic grooves & moss. */
  ruin_stone: () =>
    buildProceduralTexture('named:ruin_stone', 32, 32, (x, y) => {
      const n = hash2(x, y, 809);
      const row = Math.floor(y / 8);
      const ry = y % 8;
      const sx = (x + (row % 2) * 8) % 16;
      // Mortar joints
      if (ry === 0 || sx === 0) {
        return n > 0.78 ? 0x5c8a3c : 0x7a5728; // occasional moss in cracks
      }
      // Carved sun-rune horizontal frieze band near top & bottom
      if ((ry === 2 || ry === 5) && sx >= 3 && sx <= 13 && (sx % 2 === 1)) {
        return 0x997032;
      }
      if (ry === 1 && n > 0.35) return 0xf7de94; // sunlit top bevel
      if (ry === 7 && n < 0.5) return 0xb5873c;
      return n > 0.6 ? 0xe6be67 : n < 0.25 ? 0xc99c49 : 0xd9ae57;
    }),

  /** 16x16 faceted glowing golden-amber relic crystal. */
  amber_crystal: () =>
    buildProceduralTexture('named:amber_crystal', 16, 16, (x, y) => {
      const diag = (x + y) % 8;
      const n = hash2(x, y, 821);
      if (x === 0 || x === 15 || y === 0 || y === 15) return 0xc76b10;
      if (diag === 1 && y < 11) return 0xfff5bd; // crisp specular facet streak
      if (diag === 2) return 0xffd973;
      if (x < 6 && y < 10) return n > 0.5 ? 0xffcb57 : 0xffb733;
      if (x > 10 && y > 6) return 0xd97614;
      return n > 0.5 ? 0xffb02e : 0xeb921e;
    }),

  /** 16x16 warm kiln-fired forge brick with soot & mortar. */
  forge_brick: () =>
    buildProceduralTexture('named:forge_brick', 16, 16, (x, y) => {
      const row = Math.floor(y / 4);
      const ry = y % 4;
      const sx = (x + (row % 2) * 4) % 8;
      const n = hash2(x, y, 853);
      if (ry === 0 || sx === 0) return 0x5c3932;
      if (ry === 1 && n > 0.5) return 0xc46449;
      return n > 0.6 ? 0xad523a : n < 0.25 ? 0x82392a : 0x994532;
    }),

  /** 16x16 hammered wrought forge iron with rivets. */
  forge_metal: () =>
    buildProceduralTexture('named:forge_metal', 16, 16, (x, y) => {
      const n = hash2(x, y, 863);
      if (x === 0 || y === 0 || x === 15 || y === 15) return 0x3b404a;
      if ((x === 2 || x === 13) && (y === 2 || y === 13)) return 0xb8c0cc;
      return n > 0.65 ? 0x848b99 : n < 0.25 ? 0x555b66 : 0x6b7280;
    }),

  /** 16x16 painterly sunlit pixel leaf canopy. */
  leaf_canopy: () =>
    buildProceduralTexture('named:leaf_canopy', 16, 16, (x, y) => {
      const n = hash2(x, y, 877);
      const clump = hash2(Math.floor(x / 2), Math.floor(y / 2), 881);
      if (clump > 0.72 && n > 0.4) return 0xa3d658;
      if (clump < 0.25) return n > 0.5 ? 0x3c6e2c : 0x2f5924;
      return n > 0.55 ? 0x73b342 : 0x548f35;
    }),

  /** 16x16 soft pixel cloud shading. */
  cloud: () =>
    buildProceduralTexture('named:cloud', 16, 16, (x, y) => {
      const n = hash2(x, y, 887);
      if (y >= 12) return n > 0.5 ? 0xdfd0de : 0xd0bfd6;
      if (y <= 3) return 0xfff8eb;
      return n > 0.6 ? 0xfff3de : 0xf5e5d0;
    }),
  mossy_stone: () =>
    buildProceduralTexture('named:mossy_stone', 16, 16, (x, y) => {
      const row = Math.floor(y / 8);
      const ry = y % 8;
      const sx = (x + (row % 2) * 8) % 16;
      const n = hash2(x, y, 907);
      const moss = hash2(Math.floor(x / 2), Math.floor(y / 2), 911);
      if (ry === 0 || sx === 0) return moss > 0.45 ? 0x4f7a36 : 0x6f6a62;
      if (moss > 0.78) return n > 0.5 ? 0x6fa646 : 0x578a38;
      if (ry === 1 && n > 0.4) return 0xd8d0c0;
      return n > 0.62 ? 0xc2baaa : n < 0.25 ? 0x8e887c : 0xa9a294;
    }),

  cherry_blossom: () =>
    buildProceduralTexture('named:cherry_blossom', 16, 16, (x, y) => {
      const n = hash2(x, y, 919);
      const clump = hash2(Math.floor(x / 2), Math.floor(y / 2), 923);
      if (clump > 0.74 && n > 0.35) return 0xffd6e6;
      if (clump > 0.6) return 0xf9b4cc;
      if (clump < 0.22) return n > 0.5 ? 0xc8688e : 0xb45680;
      return n > 0.55 ? 0xf29cba : 0xe487a8;
    }),

  pine_needles: () =>
    buildProceduralTexture('named:pine_needles', 16, 16, (x, y) => {
      const n = hash2(x, y, 929);
      const tier = Math.floor(y / 4);
      if (y % 4 === 3) return 0x1f4526;
      if ((x + tier) % 3 === 0 && n > 0.4) return 0x4f8f3e;
      return n > 0.6 ? 0x3d7a36 : n < 0.25 ? 0x27552a : 0x326830;
    }),

  waterfall: () =>
    buildProceduralTexture('named:waterfall', 16, 32, (x, y) => {
      const n = hash2(x, Math.floor(y / 3), 937);
      const streak = hash2(x, 0, 941);
      if (y > 27 && hash2(x, y, 947) > 0.45) return 0xffffff;
      if (streak > 0.7) return n > 0.5 ? 0xf2fdff : 0xd8f4ff;
      if (streak < 0.25) return n > 0.5 ? 0x6fb8e0 : 0x5aa6d4;
      return n > 0.55 ? 0xa9dcf2 : 0x8ccbea;
    }),

  pagoda_roof: () =>
    buildProceduralTexture('named:pagoda_roof', 16, 16, (x, y) => {
      const ry = y % 4;
      const n = hash2(x, y, 953);
      if (ry === 0) return 0x1d3a40;
      if (x % 4 === 0) return 0x24484e;
      if (ry === 1 && n > 0.5) return 0x4f8a86;
      return n > 0.6 ? 0x3b6f70 : 0x2f5a5e;
    }),

  vista_rock: () =>
    buildProceduralTexture('named:vista_rock', 32, 32, (x, y) => {
      const n = hash2(x, y, 967);
      const band = Math.floor(y / 4);
      const ledge = y % 8 === 0;
      if (ledge && hash2(x, band, 971) > 0.35) return n > 0.5 ? 0x6f9a4a : 0x577f3c;
      if (y % 4 === 0) return 0x5a6278;
      const warm = band % 3 === 0;
      if (x < 10) return n > 0.55 ? (warm ? 0xb9a48e : 0xa4a6ae) : (warm ? 0xa08a76 : 0x8d909a);
      if (x > 22) return n > 0.5 ? 0x5f6478 : 0x525668;
      return n > 0.6 ? 0x8a8a92 : n < 0.3 ? 0x6c6c78 : 0x7b7b86;
    }),

  airship_hull: () =>
    buildProceduralTexture('named:airship_hull', 16, 16, (x, y) => {
      const n = hash2(x, y, 977);
      if (y === 3 || y === 12) return 0xc8963e;
      if (y % 4 === 0) return 0x6a4326;
      if (y < 3) return n > 0.5 ? 0xe8dcc0 : 0xdccfb0;
      return n > 0.6 ? 0xc79a62 : n < 0.3 ? 0x8e6438 : 0xab7e4a;
    }),
};

// ---------------------------------------------------------------------------
// AAA HD-2D PBR Material Profiles + Pixel-Aligned Normal & Roughness Maps
// ---------------------------------------------------------------------------

export interface PixelMaterialProfile {
  /** Base roughness (0 = mirror, 1 = matte). */
  roughness: number;
  /** Per-pixel roughness variation driven by surface luminance & crevices. */
  roughnessSpread: number;
  /** Metalness (0 = dielectric, 1 = metallic). */
  metalness: number;
  /** Tangent-space normal relief strength (0..1.5). */
  normalStrength: number;
  /** Multiplier for scene.environment HDRI sky reflections. */
  envMapIntensity: number;
  /** Tactile procedural RGB pixel-noise amplitude (0..12). */
  pixelNoise: number;
  /** Optional warm backlit SSS rim glow tint for foliage, crystals & water. */
  sssEmissive?: Hex;
  sssIntensity?: number;
}

export const PIXEL_MATERIAL_PROFILES: Record<PixelTextureName, PixelMaterialProfile> = {
  // Matte organic ground & foliage
  haven_grass:       { roughness: 0.94, roughnessSpread: 0.08, metalness: 0.0,  normalStrength: 0.45, envMapIntensity: 0.25, pixelNoise: 7 },
  sunbloom_mesa:     { roughness: 0.93, roughnessSpread: 0.08, metalness: 0.0,  normalStrength: 0.48, envMapIntensity: 0.28, pixelNoise: 7 },
  sunbloom_earth:    { roughness: 0.90, roughnessSpread: 0.10, metalness: 0.0,  normalStrength: 0.55, envMapIntensity: 0.30, pixelNoise: 9 },
  leaf_canopy:       { roughness: 0.88, roughnessSpread: 0.10, metalness: 0.0,  normalStrength: 0.52, envMapIntensity: 0.32, pixelNoise: 6, sssEmissive: 0x9ec94a, sssIntensity: 0.16 },
  cherry_blossom:    { roughness: 0.86, roughnessSpread: 0.10, metalness: 0.0,  normalStrength: 0.48, envMapIntensity: 0.34, pixelNoise: 6, sssEmissive: 0xffa4b8, sssIntensity: 0.20 },
  pine_needles:      { roughness: 0.90, roughnessSpread: 0.10, metalness: 0.0,  normalStrength: 0.55, envMapIntensity: 0.30, pixelNoise: 6, sssEmissive: 0x82b844, sssIntensity: 0.13 },

  // Matte wood, plaster & woven awnings
  timber:            { roughness: 0.88, roughnessSpread: 0.12, metalness: 0.0,  normalStrength: 0.68, envMapIntensity: 0.32, pixelNoise: 8 },
  crate_wood:        { roughness: 0.90, roughnessSpread: 0.10, metalness: 0.0,  normalStrength: 0.72, envMapIntensity: 0.30, pixelNoise: 8 },
  barrel_wood:       { roughness: 0.84, roughnessSpread: 0.18, metalness: 0.08, normalStrength: 0.74, envMapIntensity: 0.42, pixelNoise: 7 },
  half_timber_wall:  { roughness: 0.91, roughnessSpread: 0.10, metalness: 0.0,  normalStrength: 0.65, envMapIntensity: 0.28, pixelNoise: 7 },
  awning_red:        { roughness: 0.92, roughnessSpread: 0.08, metalness: 0.0,  normalStrength: 0.38, envMapIntensity: 0.25, pixelNoise: 5 },
  awning_blue:       { roughness: 0.92, roughnessSpread: 0.08, metalness: 0.0,  normalStrength: 0.38, envMapIntensity: 0.25, pixelNoise: 5 },
  cloud:             { roughness: 0.96, roughnessSpread: 0.04, metalness: 0.0,  normalStrength: 0.18, envMapIntensity: 0.22, pixelNoise: 3 },
  airship_hull:      { roughness: 0.78, roughnessSpread: 0.22, metalness: 0.18, normalStrength: 0.62, envMapIntensity: 0.65, pixelNoise: 6 },

  // Tactile stone, cobblestone, sandstone & roofs
  cobblestone_plaza: { roughness: 0.78, roughnessSpread: 0.22, metalness: 0.02, normalStrength: 0.85, envMapIntensity: 0.55, pixelNoise: 9 },
  sandstone:         { roughness: 0.82, roughnessSpread: 0.16, metalness: 0.0,  normalStrength: 0.76, envMapIntensity: 0.45, pixelNoise: 9 },
  ruin_stone:        { roughness: 0.80, roughnessSpread: 0.18, metalness: 0.02, normalStrength: 0.82, envMapIntensity: 0.50, pixelNoise: 9 },
  forge_brick:       { roughness: 0.84, roughnessSpread: 0.16, metalness: 0.02, normalStrength: 0.84, envMapIntensity: 0.44, pixelNoise: 8 },
  roof_shingles:     { roughness: 0.72, roughnessSpread: 0.18, metalness: 0.08, normalStrength: 0.80, envMapIntensity: 0.62, pixelNoise: 7 },
  pagoda_roof:       { roughness: 0.46, roughnessSpread: 0.16, metalness: 0.18, normalStrength: 0.76, envMapIntensity: 0.95, pixelNoise: 6 },
  vista_rock:        { roughness: 0.84, roughnessSpread: 0.14, metalness: 0.0,  normalStrength: 0.68, envMapIntensity: 0.42, pixelNoise: 7 },

  // Wet cliff rock & mossy stone (catches sky sheen on wet facets)
  haven_cliff:       { roughness: 0.62, roughnessSpread: 0.24, metalness: 0.05, normalStrength: 0.88, envMapIntensity: 0.78, pixelNoise: 9 },
  sunbloom_cliff:    { roughness: 0.68, roughnessSpread: 0.22, metalness: 0.04, normalStrength: 0.84, envMapIntensity: 0.68, pixelNoise: 9 },
  mossy_stone:       { roughness: 0.64, roughnessSpread: 0.24, metalness: 0.04, normalStrength: 0.86, envMapIntensity: 0.74, pixelNoise: 9 },

  // Metallic forge iron, glossy glass windows, glowing sun-crystals & shimmering water
  forge_metal:       { roughness: 0.34, roughnessSpread: 0.20, metalness: 0.84, normalStrength: 0.78, envMapIntensity: 1.30, pixelNoise: 7 },
  mullioned_window:  { roughness: 0.48, roughnessSpread: 0.42, metalness: 0.12, normalStrength: 0.70, envMapIntensity: 1.10, pixelNoise: 4 },
  amber_crystal:     { roughness: 0.22, roughnessSpread: 0.16, metalness: 0.16, normalStrength: 0.90, envMapIntensity: 1.40, pixelNoise: 5, sssEmissive: 0xffa62b, sssIntensity: 0.32 },
  waterfall:         { roughness: 0.18, roughnessSpread: 0.14, metalness: 0.12, normalStrength: 0.65, envMapIntensity: 1.45, pixelNoise: 4, sssEmissive: 0xb8eeff, sssIntensity: 0.24 },
};

export function getPixelMaterialProfile(name: PixelTextureName): PixelMaterialProfile {
  return { ...PIXEL_MATERIAL_PROFILES[name] };
}

function makeLinearDataTexture(
  data: Uint8Array,
  width: number,
  height: number,
  cacheKey: string,
): THREE.DataTexture {
  const cached = textureCache.get(cacheKey);
  if (cached) return cached;
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.flipY = true;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  textureCache.set(cacheKey, tex);
  return tex;
}

/**
 * Pixel-aligned tangent-space normalMap derived from the named texture albedo
 * luminance + surface micro-relief. Crisp NearestFilter, NoColorSpace, cached.
 */
export function getPixelNormalMap(name: PixelTextureName): THREE.DataTexture {
  const cacheKey = `normal:${name}`;
  const cached = textureCache.get(cacheKey);
  if (cached) return cached;

  const albedo = getPixelTexture(name);
  const img = albedo.image as { data: Uint8Array; width: number; height: number };
  const w = img.width;
  const h = img.height;
  const src = img.data;
  const profile = PIXEL_MATERIAL_PROFILES[name];
  const strength = profile.normalStrength * 2.2;

  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    lum[i] = (0.299 * src[o] + 0.587 * src[o + 1] + 0.114 * src[o + 2]) / 255;
  }

  const out = new Uint8Array(w * h * 4);
  const sample = (x: number, y: number): number => lum[((y + h) % h) * w + ((x + w) % w)];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Wrapped 3x3 Sobel gradient for crisp tileable pixel-aligned normals
      const tl = sample(x - 1, y - 1);
      const t  = sample(x,     y - 1);
      const tr = sample(x + 1, y - 1);
      const l  = sample(x - 1, y);
      const r  = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b  = sample(x,     y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dx * strength;
      let ny = -dy * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const o = (y * w + x) * 4;
      out[o] = clampByte((nx * 0.5 + 0.5) * 255);
      out[o + 1] = clampByte((ny * 0.5 + 0.5) * 255);
      out[o + 2] = clampByte((nz * 0.5 + 0.5) * 255);
      out[o + 3] = 255;
    }
  }
  return makeLinearDataTexture(out, w, h, cacheKey);
}

/**
 * Pixel-aligned roughnessMap derived from the named texture profile & albedo.
 * High luminance crests/rivets/wet streaks become smoother; dark seams/mortar
 * stay rough. Crisp NearestFilter, NoColorSpace, cached.
 */
export function getPixelRoughnessMap(name: PixelTextureName): THREE.DataTexture {
  const cacheKey = `roughness:${name}`;
  const cached = textureCache.get(cacheKey);
  if (cached) return cached;

  const albedo = getPixelTexture(name);
  const img = albedo.image as { data: Uint8Array; width: number; height: number };
  const w = img.width;
  const h = img.height;
  const src = img.data;
  const profile = PIXEL_MATERIAL_PROFILES[name];
  const seed = name.split("").reduce((acc, ch) => acc * 37 + ch.charCodeAt(0), 53);

  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const lum = (0.299 * src[o] + 0.587 * src[o + 1] + 0.114 * src[o + 2]) / 255;
      const jitter = (hash2(x, y, seed) - 0.5) * 0.06;
      let rVal = profile.roughness + (0.5 - lum) * profile.roughnessSpread + jitter;

      // Material-specific tactile accents
      if (name === "mullioned_window") {
        // Glossy warm glass panes vs matte wood frame
        rVal = lum > 0.48 ? 0.18 + jitter * 0.4 : 0.88 + jitter;
      } else if (name === "airship_hull" && (y === 3 || y === 12)) {
        // Polished brass hull bands
        rVal = 0.28 + jitter * 0.5;
      } else if (name === "haven_cliff" || name === "mossy_stone") {
        // Subtle vertical wet rock sheen streaks
        const wet = hash2(x, Math.floor(y / 4), seed + 19);
        if (wet > 0.72) rVal -= 0.16;
      }

      const b = clampByte(Math.max(0.08, Math.min(0.99, rVal)) * 255);
      out[o] = b;
      out[o + 1] = b;
      out[o + 2] = b;
      out[o + 3] = 255;
    }
  }
  return makeLinearDataTexture(out, w, h, cacheKey);
}

export interface PixelPbrBundle {
  name: PixelTextureName;
  profile: PixelMaterialProfile;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

/** Look up pixel-aligned PBR normal/roughness maps & material profile for any named texture. */
export function getPixelTexturePbrMaps(texture: THREE.Texture | null | undefined): PixelPbrBundle | null {
  const name = texture?.userData?.pixelTextureName as PixelTextureName | undefined;
  if (!name || !(name in PIXEL_MATERIAL_PROFILES)) return null;
  return {
    name,
    profile: PIXEL_MATERIAL_PROFILES[name],
    normalMap: getPixelNormalMap(name),
    roughnessMap: getPixelRoughnessMap(name),
  };
}

/**
 * 16x32 crisp pixel-sparkle sky-shimmer specular overlay texture for water
 * surfaces & waterfalls (NearestFilter, AdditiveBlending friendly).
 */
export function getWaterShimmerTexture(): THREE.DataTexture {
  const cacheKey = "named:water_shimmer";
  const cached = textureCache.get(cacheKey);
  if (cached) return cached;
  const w = 16;
  const h = 32;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const n = hash2(x, y, 1217);
      const wave = Math.sin((y / h) * Math.PI * 4 + x * 0.85) * 0.5 + 0.5;
      if (n > 0.86 && wave > 0.52) {
        // Crisp sunlit sky-white / warm-gold specular glint pixel
        const warm = n > 0.93;
        data[o] = warm ? 255 : 220;
        data[o + 1] = warm ? 246 : 248;
        data[o + 2] = warm ? 205 : 255;
        data[o + 3] = Math.round((0.55 + (n - 0.86) * 3.0) * 255);
      } else if (n > 0.76 && wave > 0.78) {
        // Soft sky-reflection ripple streak
        data[o] = 175;
        data[o + 1] = 232;
        data[o + 2] = 255;
        data[o + 3] = 95;
      } else {
        data[o] = 0;
        data[o + 1] = 0;
        data[o + 2] = 0;
        data[o + 3] = 0;
      }
    }
  }
  return makeDataTexture(data, w, h, cacheKey);
}

export function getPixelTexture(name: PixelTextureName): THREE.DataTexture {
  const tex = TEXTURE_BUILDERS[name]();
  tex.userData.pixelTextureName = name;
  return tex;
}

export const getHavenGrassTexture = (): THREE.DataTexture => getPixelTexture('haven_grass');
export const getCobblestonePlazaTexture = (): THREE.DataTexture => getPixelTexture('cobblestone_plaza');
export const getSunbloomMesaTexture = (): THREE.DataTexture => getPixelTexture('sunbloom_mesa');
export const getSandstoneTexture = (): THREE.DataTexture => getPixelTexture('sandstone');
export const getHavenCliffTexture = (): THREE.DataTexture => getPixelTexture('haven_cliff');
export const getSunbloomCliffTexture = (): THREE.DataTexture => getPixelTexture('sunbloom_cliff');
export const getTimberTexture = (): THREE.DataTexture => getPixelTexture('timber');
export const getRoofShinglesTexture = (): THREE.DataTexture => getPixelTexture('roof_shingles');
export const getHalfTimberWallTexture = (): THREE.DataTexture => getPixelTexture('half_timber_wall');
export const getMullionedWindowTexture = (): THREE.DataTexture => getPixelTexture('mullioned_window');
export const getAwningRedTexture = (): THREE.DataTexture => getPixelTexture('awning_red');
export const getAwningBlueTexture = (): THREE.DataTexture => getPixelTexture('awning_blue');
export const getCrateWoodTexture = (): THREE.DataTexture => getPixelTexture('crate_wood');
export const getBarrelWoodTexture = (): THREE.DataTexture => getPixelTexture('barrel_wood');
export const getRuinStoneTexture = (): THREE.DataTexture => getPixelTexture('ruin_stone');
export const getAmberCrystalTexture = (): THREE.DataTexture => getPixelTexture('amber_crystal');
export const getForgeBrickTexture = (): THREE.DataTexture => getPixelTexture('forge_brick');
export const getForgeMetalTexture = (): THREE.DataTexture => getPixelTexture('forge_metal');
export const getLeafCanopyTexture = (): THREE.DataTexture => getPixelTexture('leaf_canopy');
export const getCloudTexture = (): THREE.DataTexture => getPixelTexture('cloud');
export const getSunbloomEarthTexture = (): THREE.DataTexture => getPixelTexture('sunbloom_earth');

export const getMossyStoneTexture = (): THREE.DataTexture => getPixelTexture('mossy_stone');
export const getCherryBlossomTexture = (): THREE.DataTexture => getPixelTexture('cherry_blossom');
export const getPineNeedlesTexture = (): THREE.DataTexture => getPixelTexture('pine_needles');
export const getWaterfallTexture = (): THREE.DataTexture => getPixelTexture('waterfall');
export const getPagodaRoofTexture = (): THREE.DataTexture => getPixelTexture('pagoda_roof');
export const getVistaRockTexture = (): THREE.DataTexture => getPixelTexture('vista_rock');
export const getAirshipHullTexture = (): THREE.DataTexture => getPixelTexture('airship_hull');

export const PIXEL_TEXTURE_NAMES: readonly PixelTextureName[] = Object.keys(TEXTURE_BUILDERS) as PixelTextureName[];
