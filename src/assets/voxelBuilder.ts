import * as THREE from 'three';
import { getPixelTexturePbrMaps } from './palettes';

/**
 * Voxel-grid -> merged BufferGeometry builder for Skyrift's 3D pixel art.
 *
 * - Hidden faces between adjacent solid voxels are culled.
 * - Face colors are baked into a vertex color attribute with directional
 *   pixel-art shading (bright top, neutral sides, darker underside), so models
 *   read crisply even with MeshBasicMaterial / minimal lighting.
 * - One merged mesh per voxel group => minimal draw calls on mobile.
 */

export type Hex = number;

export interface VoxelShading {
  top: number;
  bottom: number;
  /** +X / -X faces */
  sideX: number;
  /** +Z / -Z faces */
  sideZ: number;
}

export const DEFAULT_SHADING: VoxelShading = { top: 1.0, bottom: 0.72, sideX: 0.9, sideZ: 0.95 };

export interface VoxelGeometryOptions {
  /** World size of one voxel (default 1). */
  voxelSize?: number;
  /** Offset applied to voxel coordinates before scaling (in voxel units). */
  offset?: [number, number, number];
  shading?: Partial<VoxelShading>;
  /** Cull faces hidden by neighboring voxels (default true). */
  cullHidden?: boolean;
}

interface Voxel {
  color: Hex;
  emissive: boolean;
}

const key = (x: number, y: number, z: number): string => `${x},${y},${z}`;

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** Convert an sRGB hex to linear RGB floats (Three's working color space). */
export function hexToLinear(hex: Hex, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  out[0] = srgbToLinear(((hex >> 16) & 0xff) / 255);
  out[1] = srgbToLinear(((hex >> 8) & 0xff) / 255);
  out[2] = srgbToLinear((hex & 0xff) / 255);
  return out;
}

/**
 * Sparse integer voxel grid. Coordinates are integer voxel indices; a voxel at
 * (x, y, z) occupies [x, x+1] x [y, y+1] x [z, z+1] in voxel units.
 */
export class VoxelGrid {
  private voxels = new Map<string, Voxel>();

  get size(): number {
    return this.voxels.size;
  }

  has(x: number, y: number, z: number): boolean {
    return this.voxels.has(key(x, y, z));
  }

  get(x: number, y: number, z: number): Hex | undefined {
    return this.voxels.get(key(x, y, z))?.color;
  }

  /** Set (or overwrite) a voxel. */
  set(x: number, y: number, z: number, color: Hex, emissive = false): this {
    this.voxels.set(key(Math.round(x), Math.round(y), Math.round(z)), { color, emissive });
    return this;
  }

  remove(x: number, y: number, z: number): this {
    this.voxels.delete(key(x, y, z));
    return this;
  }

  clear(): this {
    this.voxels.clear();
    return this;
  }

  /** Fill an inclusive axis-aligned box of voxels. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: Hex, emissive = false): this {
    const [ax, bx] = x0 <= x1 ? [x0, x1] : [x1, x0];
    const [ay, by] = y0 <= y1 ? [y0, y1] : [y1, y0];
    const [az, bz] = z0 <= z1 ? [z0, z1] : [z1, z0];
    for (let x = ax; x <= bx; x++) for (let y = ay; y <= by; y++) for (let z = az; z <= bz; z++) this.set(x, y, z, color, emissive);
    return this;
  }

  /** Fill a box but only where empty (useful for layering details without clobbering). */
  boxIfEmpty(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: Hex): this {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++)
      for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
        for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) if (!this.has(x, y, z)) this.set(x, y, z, color);
    return this;
  }

  /** Hollow rectangular shell (walls only, no interior fill). */
  shell(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: Hex): this {
    const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
    const ay = Math.min(y0, y1), by = Math.max(y0, y1);
    const az = Math.min(z0, z1), bz = Math.max(z0, z1);
    for (let x = ax; x <= bx; x++)
      for (let y = ay; y <= by; y++)
        for (let z = az; z <= bz; z++)
          if (x === ax || x === bx || y === ay || y === by || z === az || z === bz) this.set(x, y, z, color);
    return this;
  }

  /**
   * Paint a vertical slice from ASCII rows. `rows[0]` is the top row.
   * axis 'z': rows go along +Y downward, columns along +X (front/back view at fixed z... )
   * Simpler: each row is a string of x columns; the row index descends in y.
   */
  paintXY(rows: readonly string[], palette: Record<string, Hex>, originX: number, topY: number, z: number): this {
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      for (let c = 0; c < row.length; c++) {
        const ch = row[c];
        if (ch === '.' || ch === ' ') continue;
        const col = palette[ch];
        if (col === undefined) continue;
        this.set(originX + c, topY - r, z, col);
      }
    }
    return this;
  }

  /** Mirror all voxels across the plane x = axisX (in voxel-center space: x' = 2*axisX - 1 - x). */
  mirroredX(axisX = 0): VoxelGrid {
    const out = new VoxelGrid();
    for (const [k, v] of this.voxels) {
      const [x, y, z] = k.split(',').map(Number);
      out.voxels.set(key(2 * axisX - 1 - x, y, z), { ...v });
    }
    return out;
  }

  /** Copy another grid's voxels into this one (overwriting). */
  merge(other: VoxelGrid, dx = 0, dy = 0, dz = 0): this {
    for (const [k, v] of other.voxels) {
      const [x, y, z] = k.split(',').map(Number);
      this.voxels.set(key(x + dx, y + dy, z + dz), { ...v });
    }
    return this;
  }

  bounds(): { min: [number, number, number]; max: [number, number, number] } {
    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (const k of this.voxels.keys()) {
      const c = k.split(',').map(Number);
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], c[i]);
        max[i] = Math.max(max[i], c[i] + 1);
      }
    }
    return { min, max };
  }

  forEach(fn: (x: number, y: number, z: number, color: Hex, emissive: boolean) => void): void {
    for (const [k, v] of this.voxels) {
      const [x, y, z] = k.split(',').map(Number);
      fn(x, y, z, v.color, v.emissive);
    }
  }

  /** Build merged vertex-colored geometry for the non-emissive voxels. */
  buildGeometry(options: VoxelGeometryOptions = {}): THREE.BufferGeometry {
    return this.buildSplit(options).solid;
  }

  /** Build geometry containing only the emissive voxels (full bright, no shading). */
  buildEmissiveGeometry(options: VoxelGeometryOptions = {}): THREE.BufferGeometry {
    return this.buildSplit(options).emissive ?? new THREE.BufferGeometry();
  }

  private buildSplit(options: VoxelGeometryOptions): { solid: THREE.BufferGeometry; emissive: THREE.BufferGeometry | null } {
    const s = options.voxelSize ?? 1;
    const off = options.offset ?? [0, 0, 0];
    const shading: VoxelShading = { ...DEFAULT_SHADING, ...(options.shading ?? {}) };
    const cull = options.cullHidden ?? true;

    const solid = makeBuffers();
    const glow = makeBuffers();
    let hasGlow = false;
    const rgb: [number, number, number] = [0, 0, 0];

    // Greedy meshing: merge coplanar exposed faces that share colour + emissive
    // flag into maximal rectangles, keeping the crisp voxel silhouette while
    // cutting triangle counts dramatically for mobile.
    type Mask = (string | null)[];
    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3;
      const v = (axis + 2) % 3;
      for (const dir of [1, -1]) {
        // group faces by plane coordinate
        const planes = new Map<number, { x: number[]; key: string; color: Hex; emissive: boolean }[]>();
        for (const [k, vox] of this.voxels) {
          const c = k.split(',').map(Number);
          if (cull) {
            const n = [c[0], c[1], c[2]];
            n[axis] += dir;
            if (this.voxels.has(key(n[0], n[1], n[2]))) continue;
          }
          const plane = dir > 0 ? c[axis] + 1 : c[axis];
          let list = planes.get(plane);
          if (!list) planes.set(plane, (list = []));
          list.push({ x: c, key: `${c[u]},${c[v]}`, color: vox.color, emissive: vox.emissive });
        }
        for (const [plane, faces] of planes) {
          let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
          const cells = new Map<string, { color: Hex; emissive: boolean }>();
          for (const f of faces) {
            minU = Math.min(minU, f.x[u]); maxU = Math.max(maxU, f.x[u]);
            minV = Math.min(minV, f.x[v]); maxV = Math.max(maxV, f.x[v]);
            cells.set(f.key, { color: f.color, emissive: f.emissive });
          }
          const w = maxU - minU + 1;
          const h = maxV - minV + 1;
          const mask: Mask = new Array(w * h).fill(null);
          const info = new Map<string, { color: Hex; emissive: boolean }>();
          for (const [kk, val] of cells) {
            const [cu, cv] = kk.split(',').map(Number);
            const id = `${val.color}|${val.emissive ? 1 : 0}`;
            mask[(cv - minV) * w + (cu - minU)] = id;
            info.set(id, val);
          }
          for (let j = 0; j < h; j++) {
            for (let i = 0; i < w; ) {
              const id = mask[j * w + i];
              if (id === null) { i++; continue; }
              let rw = 1;
              while (i + rw < w && mask[j * w + i + rw] === id) rw++;
              let rh = 1;
              outer: while (j + rh < h) {
                for (let q = 0; q < rw; q++) if (mask[(j + rh) * w + i + q] !== id) break outer;
                rh++;
              }
              for (let b = 0; b < rh; b++) for (let a = 0; a < rw; a++) mask[(j + b) * w + i + a] = null;

              const val = info.get(id)!;
              const target = val.emissive ? glow : solid;
              if (val.emissive) hasGlow = true;
              hexToLinear(val.color, rgb);
              const shadeKey: keyof VoxelShading = axis === 1 ? (dir > 0 ? 'top' : 'bottom') : axis === 0 ? 'sideX' : 'sideZ';
              const shade = val.emissive ? 1 : shading[shadeKey];
              const f = Math.pow(shade, 2.2);

              const u0 = minU + i, v0 = minV + j;
              const corners: number[][] = [];
              for (const [du, dv] of [[0, 0], [rw, 0], [rw, rh], [0, rh]]) {
                const p = [0, 0, 0];
                p[axis] = plane;
                p[u] = u0 + du;
                p[v] = v0 + dv;
                corners.push(p);
              }
              // Ensure CCW winding when viewed from outside.
              // u x v = axis direction for (axis, u, v) cyclic; our corner order is CCW for +axis.
              const order = dir > 0 ? [0, 1, 2, 3] : [0, 3, 2, 1];
              const base = target.positions.length / 3;
              for (const oi of order) {
                const p = corners[oi];
                target.positions.push((p[0] + off[0]) * s, (p[1] + off[1]) * s, (p[2] + off[2]) * s);
                const nrm = [0, 0, 0];
                nrm[axis] = dir;
                target.normals.push(nrm[0], nrm[1], nrm[2]);
                target.colors.push(Math.min(1, rgb[0] * f), Math.min(1, rgb[1] * f), Math.min(1, rgb[2] * f));
              }
              target.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
              i += rw;
            }
          }
        }
      }
    }

    return { solid: toGeometry(solid), emissive: hasGlow ? toGeometry(glow) : null };
  }

  /**
   * Build a THREE.Group containing one merged vertex-colored mesh, plus a
   * second unlit bright mesh if any emissive voxels were added.
   */
  buildGroup(options: VoxelGeometryOptions & { material?: THREE.Material; name?: string } = {}): THREE.Group {
    const group = new THREE.Group();
    if (options.name) group.name = options.name;
    const { solid, emissive } = this.buildSplit(options);
    if ((solid.getAttribute('position')?.count ?? 0) > 0) {
      const mesh = new THREE.Mesh(solid, options.material ?? createVoxelMaterial());
      mesh.name = 'voxel_solid';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    } else {
      solid.dispose();
    }
    if (emissive) {
      const mesh = new THREE.Mesh(emissive, createEmissiveVoxelMaterial());
      mesh.name = 'voxel_emissive';
      group.add(mesh);
    }
    return group;
  }
}

interface Buffers {
  positions: number[];
  normals: number[];
  colors: number[];
  indices: number[];
}
const makeBuffers = (): Buffers => ({ positions: [], normals: [], colors: [], indices: [] });

function toGeometry(b: Buffers): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.normals, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.colors, 3));
  g.setIndex(b.indices);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export function createVoxelGrid(): VoxelGrid {
  return new VoxelGrid();
}

/** Lit PBR vertex-colored material: catches golden-hour directional light + HDRI sky fill. */
export function createVoxelMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.06,
    envMapIntensity: 0.5,
  });
}

/**
 * Bake vertical crevice ambient occlusion into vertex colors of a Cylinder/Cone/Box
 * BufferGeometry (bottom vertices darkened toward bottomAO, top toward topAO).
 * Zero extra triangles or draw calls.
 */
export function bakeVerticalAO(
  geo: THREE.BufferGeometry,
  bottomAO = 0.74,
  topAO = 1.0,
): THREE.BufferGeometry {
  const pos = geo.getAttribute("position") as THREE.BufferAttribute | undefined;
  if (!pos || pos.count === 0) return geo;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(1e-5, maxY - minY);
  const existing = geo.getAttribute("color") as THREE.BufferAttribute | undefined;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - minY) / span;
    const ao = Math.pow(bottomAO + (topAO - bottomAO) * t, 2.2);
    const o = i * 3;
    if (existing) {
      colors[o] = existing.getX(i) * ao;
      colors[o + 1] = existing.getY(i) * ao;
      colors[o + 2] = existing.getZ(i) * ao;
    } else {
      colors[o] = ao;
      colors[o + 1] = ao;
      colors[o + 2] = ao;
    }
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

/** Unlit bright material for emissive voxel accents (crystals, eyes, lanterns). */
export function createEmissiveVoxelMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ vertexColors: true });
}

/**
 * Build merged vertex-colored geometry from a list of voxel cells.
 * Cells are [x, y, z, colorHex].
 */
export function buildVoxelGeometry(
  cells: ReadonlyArray<readonly [number, number, number, Hex]>,
  options: VoxelGeometryOptions = {},
): THREE.BufferGeometry {
  const grid = new VoxelGrid();
  for (const [x, y, z, c] of cells) grid.set(x, y, z, c);
  return grid.buildGeometry(options);
}

// ---------------------------------------------------------------------------
// Boxes (optionally textured with crisp NearestFilter pixel textures)
// ---------------------------------------------------------------------------

export interface BoxOptions {
  texture?: THREE.Texture;
  /** World units per texture tile (default 1). Keeps texel density consistent. */
  unitsPerTile?: number;
  color?: Hex;
  /** Bake subtle directional shading into vertex colors (default true). */
  shaded?: boolean;
  shading?: Partial<VoxelShading>;
  transparent?: boolean;
  opacity?: number;
  /** Render both sides (flags / cloth / bunting). */
  doubleSide?: boolean;
  /** Optional emissive tint for lit glowing accents (windows, crystals). */
  emissive?: Hex;
  emissiveIntensity?: number;
  /** Shadow flags (both default true for lit boxes). */
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Use unlit MeshBasicMaterial instead of lit MeshStandardMaterial. */
  unlit?: boolean;
  /** Optional PBR overrides (auto-populated from named pixel textures when omitted). */
  roughness?: number;
  metalness?: number;
  envMapIntensity?: number;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
  normalScale?: number;
  /** Baked crevice AO multiplier for bottom vertices of vertical faces (default 0.86). */
  aoBottom?: number;
  /** Baked crevice AO multiplier for top vertices of vertical faces (e.g. under eaves, default 1.0). */
  aoTop?: number;
}

const boxMaterialCache = new Map<string, THREE.Material>();

function getBoxMaterial(opts: BoxOptions, shaded: boolean): THREE.Material {
  const color = opts.color ?? 0xffffff;
  const pbr = getPixelTexturePbrMaps(opts.texture);
  const emissive = opts.emissive ?? pbr?.profile.sssEmissive ?? 0x000000;
  const emissiveIntensity = opts.emissiveIntensity ?? (opts.emissive !== undefined ? 1 : (pbr?.profile.sssIntensity ?? 0));
  const unlit = opts.unlit ?? false;
  const normalMap = opts.normalMap ?? pbr?.normalMap ?? null;
  const roughnessMap = opts.roughnessMap ?? pbr?.roughnessMap ?? null;
  const roughness = opts.roughness ?? (roughnessMap ? 1.0 : (pbr?.profile.roughness ?? 0.86));
  const metalness = opts.metalness ?? pbr?.profile.metalness ?? 0.0;
  const envMapIntensity = opts.envMapIntensity ?? pbr?.profile.envMapIntensity ?? 0.42;
  const normalScale = opts.normalScale ?? pbr?.profile.normalStrength ?? 0.65;

  const k = [
    unlit ? "basic" : "std",
    opts.texture?.uuid ?? "none",
    normalMap?.uuid ?? "none",
    roughnessMap?.uuid ?? "none",
    shaded ? "vc" : "flat",
    color,
    emissive,
    emissiveIntensity,
    roughness,
    metalness,
    envMapIntensity,
    normalScale,
    opts.transparent ? 1 : 0,
    opts.opacity ?? 1,
    opts.doubleSide ? 1 : 0,
  ].join("|");
  let m = boxMaterialCache.get(k);
  if (!m) {
    if (unlit) {
      m = new THREE.MeshBasicMaterial({
        map: opts.texture ?? null,
        vertexColors: shaded,
        color: new THREE.Color(color),
        transparent: opts.transparent ?? false,
        opacity: opts.opacity ?? 1,
        side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
        depthWrite: !(opts.transparent ?? false) || (opts.opacity ?? 1) > 0.9,
      });
    } else {
      m = new THREE.MeshStandardMaterial({
        map: opts.texture ?? null,
        normalMap,
        ...(normalMap ? { normalScale: new THREE.Vector2(normalScale, normalScale) } : {}),
        roughnessMap,
        roughness,
        metalness,
        envMapIntensity,
        vertexColors: shaded,
        color: new THREE.Color(color),
        emissive: new THREE.Color(emissive),
        emissiveIntensity,
        transparent: opts.transparent ?? false,
        opacity: opts.opacity ?? 1,
        side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
        depthWrite: !(opts.transparent ?? false) || (opts.opacity ?? 1) > 0.9,
      });
    }
    boxMaterialCache.set(k, m);
  }
  return m;
}

/**
 * Axis-aligned box geometry centered at origin, with UVs scaled so the pixel
 * texture tiles at a constant texel density, and optional baked face shading.
 */
export function createBoxGeometry(w: number, h: number, d: number, opts: BoxOptions = {}): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const shaded = opts.shaded ?? true;
  const shading: VoxelShading = { ...DEFAULT_SHADING, ...(opts.shading ?? {}) };
  const upt = opts.unitsPerTile ?? 1;

  // BoxGeometry face order: +x, -x, +y, -y, +z, -z; 4 verts each.
  const faceShade = [shading.sideX, shading.sideX, shading.top, shading.bottom, shading.sideZ, shading.sideZ];
  const faceDims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  const uv = g.getAttribute("uv") as THREE.BufferAttribute;
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  const aoBottom = opts.aoBottom ?? 0.86;
  const aoTop = opts.aoTop ?? 1.0;
  const colors: number[] = [];
  for (let f = 0; f < 6; f++) {
    const [fu, fv] = faceDims[f];
    const isSide = f === 0 || f === 1 || f === 4 || f === 5;
    for (let i = 0; i < 4; i++) {
      const idx = f * 4 + i;
      uv.setXY(idx, uv.getX(idx) * (fu / upt), uv.getY(idx) * (fv / upt));
      let shade = faceShade[f];
      if (isSide) {
        shade *= pos.getY(idx) < 0 ? aoBottom : aoTop;
      } else if (f === 3) {
        shade *= aoBottom;
      }
      const c = shaded ? Math.pow(shade, 2.2) : 1;
      colors.push(c, c, c);
    }
  }
  uv.needsUpdate = true;
  if (shaded) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return g;
}

/** Create a box mesh (textured with a crisp pixel texture if provided). */
export function createBox(w: number, h: number, d: number, opts: BoxOptions = {}): THREE.Mesh {
  const shaded = opts.shaded ?? true;
  const mesh = new THREE.Mesh(createBoxGeometry(w, h, d, opts), getBoxMaterial(opts, shaded));
  mesh.castShadow = opts.castShadow ?? !opts.unlit;
  mesh.receiveShadow = opts.receiveShadow ?? !opts.unlit;
  return mesh;
}

/** Textured voxel box helper. */
export function createTexturedBox(w: number, h: number, d: number, texture: THREE.Texture, opts: Omit<BoxOptions, 'texture'> = {}): THREE.Mesh {
  return createBox(w, h, d, { ...opts, texture });
}

/** Bright unlit accent box (crystals, glows, lantern cores). */
export function createEmissiveBox(w: number, h: number, d: number, color: Hex, opts: { texture?: THREE.Texture; opacity?: number } = {}): THREE.Mesh {
  const transparent = opts.opacity !== undefined && opts.opacity < 1;
  const mesh = new THREE.Mesh(
    createBoxGeometry(w, h, d, { shaded: false }),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(color), map: opts.texture ?? null, transparent, opacity: opts.opacity ?? 1 }),
  );
  mesh.name = 'emissive_box';
  mesh.userData.emissiveAccent = true;
  return mesh;
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

/** Count rendered triangles under an object (instances counted per instance). */
export function countTriangles(object: THREE.Object3D): number {
  let tris = 0;
  object.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const geo = mesh.geometry as THREE.BufferGeometry | undefined;
    if (!geo || !(mesh as unknown as { isMesh?: boolean }).isMesh) return;
    const index = geo.getIndex();
    const count = index ? index.count : geo.getAttribute('position')?.count ?? 0;
    let t = count / 3;
    const inst = o as THREE.InstancedMesh;
    if ((inst as unknown as { isInstancedMesh?: boolean }).isInstancedMesh) t *= inst.count;
    tris += t;
  });
  return Math.round(tris);
}

/** Count drawable objects (meshes/lines/points/sprites) = approximate draw calls. */
export function countDrawCalls(object: THREE.Object3D): number {
  let n = 0;
  object.traverse((o) => {
    const a = o as unknown as { isMesh?: boolean; isLine?: boolean; isPoints?: boolean; isSprite?: boolean };
    if (a.isMesh || a.isLine || a.isPoints || a.isSprite) n++;
  });
  return n;
}

let shadowTexture: THREE.DataTexture | null = null;

function getShadowTexture(): THREE.DataTexture {
  if (shadowTexture) return shadowTexture;
  const size = 16;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - size / 2) / (size / 2);
      const dy = (y + 0.5 - size / 2) / (size / 2);
      const r = Math.sqrt(dx * dx + dy * dy);
      const i = (y * size + x) * 4;
      // stepped pixel falloff
      const a = r < 0.55 ? 1 : r < 0.8 ? 0.7 : r < 1.0 ? 0.35 : 0;
      data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = Math.round(a * 255);
    }
  }
  shadowTexture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  shadowTexture.magFilter = THREE.NearestFilter;
  shadowTexture.minFilter = THREE.NearestFilter;
  shadowTexture.generateMipmaps = false;
  shadowTexture.needsUpdate = true;
  return shadowTexture;
}

/**
 * Dark translucent pixel-edged disc to place under characters/mobs.
 * Lies flat on XZ at y = 0.02, no depth writes, cheap (2 triangles).
 */
export function createContactShadow(radius: number, opacity = 0.38): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x1a2238,
    map: getShadowTexture(),
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'contact_shadow';
  mesh.position.y = 0.02;
  mesh.renderOrder = 1;
  return mesh;
}

/** Dispose geometries & unique materials under an object (shared cached textures are kept). */
export function disposeObject(object: THREE.Object3D): void {
  const shared = new Set<THREE.Material>(boxMaterialCache.values());
  object.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) if (!shared.has(m)) m.dispose();
  });
}
