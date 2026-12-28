import * as THREE from 'three';
import type { HeroClassId } from './palettes';
import type { HeroModelHandle } from './heroModels';
import { applyPixelTextureSettings } from './palettes';
import { loadImageSilently } from './vfxModels';
import { createClock } from './hd2dSpriteBase';

/**
 * Voidless animated hero strips (AAA HD-2D pass).
 *
 * Each playable hero keeps its procedural HD-2D sprite rig (headless-safe
 * fallback). In the browser the rig silently upgrades to the class's 16-frame
 * horizontal idle strip under /sprites/hero_<class>_anim.png, following the
 * same conventions as /sprites/sunstone_colossus_anim.png:
 *  - NearestFilter mag/min, generateMipmaps = false, SRGBColorSpace
 *  - horizontal UV stepping: repeat (1/16, 1), offset (frame/16, 0)
 *  - MeshLambertMaterial kept on the sprite plane (flashHit unchanged)
 *  - feet grounded at y = 0 (compensating transparent padding under the feet)
 *  - existing contact shadow + camera-relative horizontal auto-flip preserved
 * Walk / attack / dash have no dedicated Voidless frames, so the idle strip
 * keeps playing while subtle stride bob/lean and attack lunge/tilt juice is
 * layered on the sprite quad.
 */

export const HERO_ANIM_FRAME_COUNT = 16;
/** Playback rate of the 16-frame idle loop (2 s per loop), matching the boss strip. */
export const HERO_ANIM_FPS = 8;

export interface HeroAnimSpriteConfig {
  url: string;
  frames: number;
  frameWidth: number;
  frameHeight: number;
  /** Fully transparent pixel rows beneath the lowest foot pixel in the trimmed frame. */
  bottomPadPx: number;
}

export const HERO_ANIM_SPRITES: Readonly<Record<HeroClassId, HeroAnimSpriteConfig>> = {
  sky_knight: { url: '/sprites/hero_sky_knight_anim.png', frames: 16, frameWidth: 133, frameHeight: 133, bottomPadPx: 0 },
  gale_tamer: { url: '/sprites/hero_gale_tamer_anim.png', frames: 16, frameWidth: 131, frameHeight: 131, bottomPadPx: 1 },
  runesmith: { url: '/sprites/hero_runesmith_anim.png', frames: 16, frameWidth: 133, frameHeight: 133, bottomPadPx: 1 },
  tide_weaver: { url: '/sprites/hero_tide_weaver_anim.png', frames: 16, frameWidth: 132, frameHeight: 132, bottomPadPx: 2 },
};

/** Frame index for a 16-frame strip at HERO_ANIM_FPS. */
export function heroAnimFrameIndex(timeSec: number, frames = HERO_ANIM_FRAME_COUNT, fps = HERO_ANIM_FPS): number {
  const t = Number.isFinite(timeSec) ? Math.abs(timeSec) : 0;
  return Math.floor(t * fps) % frames;
}

/** Horizontal strip UV stepping (same as sunstone_colossus_anim.png). */
export function setHeroAnimStripFrame(tex: THREE.Texture, frame: number, frames = HERO_ANIM_FRAME_COUNT): void {
  const i = ((Math.floor(frame) % frames) + frames) % frames;
  tex.repeat.set(1 / frames, 1);
  tex.offset.set(i / frames, 0);
}

/** Strip bound to each hero group (by the browser loader or by tests). */
const boundStrips = new WeakMap<THREE.Group, THREE.Texture>();

function configureStripTexture(tex: THREE.Texture, frames: number): void {
  applyPixelTextureSettings(tex);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  setHeroAnimStripFrame(tex, 0, frames);
  tex.needsUpdate = true;
}

interface StripMeshes {
  sprite: THREE.Mesh;
  emissive: THREE.Mesh | null;
  mat: THREE.MeshLambertMaterial;
  depth: THREE.MeshDepthMaterial | null;
}

function findStripMeshes(group: THREE.Group, classId: HeroClassId): StripMeshes | null {
  const sprite = group.getObjectByName(classId + '_sprite') as THREE.Mesh | undefined;
  if (!sprite) return null;
  const mat = sprite.material as THREE.MeshLambertMaterial;
  if (!mat || !(mat as unknown as { isMeshLambertMaterial?: boolean }).isMeshLambertMaterial) return null;
  const emissiveName = classId === 'sky_knight' ? 'sky_knight_runes_emissive' : classId + '_emissive';
  const emissive = (group.getObjectByName(emissiveName) as THREE.Mesh | undefined) ?? null;
  const depth = (sprite.customDepthMaterial as THREE.MeshDepthMaterial | undefined) ?? null;
  return { sprite, emissive, mat, depth };
}

/**
 * Swap a hero rig onto an animated strip texture. Exported so unit tests can
 * exercise the browser upgrade path headlessly with a DataTexture.
 */
export function applyHeroAnimStrip(
  handle: HeroModelHandle,
  classId: HeroClassId,
  texture: THREE.Texture,
  frameHeight = HERO_ANIM_SPRITES[classId].frameHeight,
): boolean {
  const m = findStripMeshes(handle.group, classId);
  if (!m) return false;
  const cfg = HERO_ANIM_SPRITES[classId];
  configureStripTexture(texture, cfg.frames);
  m.mat.map = texture;
  m.mat.needsUpdate = true;
  if (m.depth) {
    m.depth.map = texture;
    m.depth.needsUpdate = true;
  }
  if (m.emissive) m.emissive.visible = false; // procedural glow mask no longer matches the Voidless art

  // Ground the lowest foot pixel at y = 0: shift the quad down by the transparent padding.
  const geo = m.sprite.geometry as THREE.PlaneGeometry;
  const quadH = geo.parameters?.height ?? 2.34;
  const pad = frameHeight > 0 ? (cfg.bottomPadPx / frameHeight) * quadH : 0;
  m.sprite.position.y -= pad;
  if (m.emissive) m.emissive.position.y -= pad;

  boundStrips.set(handle.group, texture);
  handle.group.userData.spriteSource = 'external_anim';
  handle.group.userData.animStripUrl = cfg.url;
  handle.group.userData.animFrames = cfg.frames;
  return true;
}

/**
 * Wrap a procedural hero handle so it upgrades to its Voidless 16-frame strip
 * in the browser and layers movement/attack juice on top.
 */
export function attachHeroAnimSprite(inner: HeroModelHandle, classId: HeroClassId): HeroModelHandle {
  const cfg = HERO_ANIM_SPRITES[classId];
  const group = inner.group;
  const meshes = findStripMeshes(group, classId);
  group.userData.spriteSource = 'procedural';
  group.userData.animStripUrl = cfg.url;

  let strip: THREE.Texture | null = null;
  let disposed = false;

  if (meshes) {
    void loadImageSilently(cfg.url)
      .then((img) => {
        if (!img || disposed) return;
        const tex = new THREE.Texture(img);
        const h = img.naturalHeight || img.height || cfg.frameHeight;
        if (applyHeroAnimStrip(inner, classId, tex, h)) strip = tex;
        else tex.dispose();
      })
      .catch(() => undefined);
  }

  const clock = createClock();
  let attackPhase = 0;
  let moveBlend = 0;
  let attackBlend = 0;
  const base = meshes
    ? {
        y: meshes.sprite.position.y,
        z: meshes.sprite.position.z,
        ey: meshes.emissive?.position.y ?? 0,
        ez: meshes.emissive?.position.z ?? 0,
      }
    : null;
  let grounded = false;

  const quadW = meshes ? ((meshes.sprite.geometry as THREE.PlaneGeometry).parameters?.width ?? 2.34) : 2.34;

  const placeQuad = (dy: number, dz: number, tilt: number): void => {
    if (!meshes || !base) return;
    // Tilting rotates about the quad centre; lift so the lower corner never dips below the ground.
    dy += Math.abs(Math.sin(tilt)) * quadW * 0.5;
    meshes.sprite.position.y = base.y + dy;
    meshes.sprite.position.z = base.z + dz;
    meshes.sprite.rotation.z = tilt;
    if (meshes.emissive) {
      meshes.emissive.position.y = base.ey + dy;
      meshes.emissive.position.z = base.ez + dz;
      meshes.emissive.rotation.z = tilt;
    }
  };

  const animate = (timeSec: number, isMoving: boolean, isAttacking: boolean): void => {
    const dt = clock(timeSec);
    inner.animate(timeSec, isMoving, isAttacking);
    strip = boundStrips.get(group) ?? strip;
    if (!strip || !meshes || !base) return;

    // The procedural rig swaps its own frame maps inside animate(); keep the strip bound.
    if (meshes.mat.map !== strip) meshes.mat.map = strip;
    if (meshes.depth && meshes.depth.map !== strip) meshes.depth.map = strip;
    if (!grounded) {
      // Capture the grounded rest position (post padding shift) once.
      base.y = meshes.sprite.position.y;
      base.ey = meshes.emissive?.position.y ?? 0;
      grounded = true;
    }

    const frame = heroAnimFrameIndex(timeSec, cfg.frames);
    setHeroAnimStripFrame(strip, frame, cfg.frames);
    group.userData.animFrame = frame;

    if (isAttacking) attackPhase += dt;
    else attackPhase = 0;
    moveBlend += ((isMoving ? 1 : 0) - moveBlend) * Math.min(1, dt * 12);
    attackBlend += ((isAttacking ? 1 : 0) - attackBlend) * Math.min(1, dt * 16);

    // Stride bob + forward lean while moving (dash counts as moving on the client).
    const stride = Math.abs(timeSec) * 11;
    const bob = Math.abs(Math.sin(stride)) * 0.05 * moveBlend;
    const sway = Math.sin(stride) * 0.025 * moveBlend;
    let lean = -0.07 * moveBlend + sway;

    // Attack: quick lunge toward facing (+Z) with a tilt, cycling every 0.36 s.
    const cycle = (attackPhase % 0.36) / 0.36;
    const reach = cycle < 0.3 ? cycle / 0.3 : 1 - (cycle - 0.3) / 0.7;
    const lunge = 0.12 * reach * attackBlend;
    lean += 0.1 * reach * attackBlend;

    placeQuad(bob, lunge, lean);
  };

  return {
    group,
    animate,
    flashHit: () => inner.flashHit(),
    updateFlash: inner.updateFlash ? (dt: number) => inner.updateFlash!(dt) : undefined,
    dispose: () => {
      disposed = true;
      (boundStrips.get(group) ?? strip)?.dispose();
      boundStrips.delete(group);
      strip = null;
      inner.dispose?.();
    },
  };
}
