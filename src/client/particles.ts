import * as THREE from 'three';

export type ParticleTide = 'haven' | 'sunbloom';

export interface AmbientParticleHandle {
  group: THREE.Group;
  readonly pollenCount: number;
  readonly mistCount: number;
  readonly sparkCount: number;
  update(dt: number, timeSec: number): void;
  dispose(): void;
}

export interface SlashArcPool {
  group: THREE.Group;
  readonly capacity: number;
  play(x: number, z: number, facing: number, classId: string, timeSec: number): void;
  update(dt: number, timeSec: number): void;
  dispose(): void;
}

const CLASS_SLASH: Record<string, number> = {
  sky_knight: 0x8fe8ff,
  gale_tamer: 0x6dffb4,
  runesmith: 0xffc24a,
  tide_weaver: 0xc9a6ff,
};

const POINT_VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vAlpha = aAlpha;
  vColor = color;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (180.0 / max(1.0, -mv.z));
  gl_Position = projectionMatrix * mv;
}
`;

const POINT_FRAG = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p) * 2.0;
  float soft = smoothstep(1.0, 0.15, d);
  if (soft <= 0.01) discard;
  gl_FragColor = vec4(vColor, vAlpha * soft);
}
`;

interface DriftSpec {
  count: number;
  color: number;
  size: number;
  alpha: number;
  kind: 'pollen' | 'mist' | 'spark';
}

function buildPoints(spec: DriftSpec, seed: number): {
  points: THREE.Points;
  base: Float32Array;
  phase: Float32Array;
} {
  const positions = new Float32Array(spec.count * 3);
  const colors = new Float32Array(spec.count * 3);
  const sizes = new Float32Array(spec.count);
  const alphas = new Float32Array(spec.count);
  const base = new Float32Array(spec.count * 3);
  const phase = new Float32Array(spec.count);
  const col = new THREE.Color(spec.color);

  for (let i = 0; i < spec.count; i++) {
    const a = (i * 2.399 + seed) % (Math.PI * 2);
    let x = 0;
    let y = 1;
    let z = 0;
    if (spec.kind === 'pollen') {
      const r = 4 + ((i * 17) % 22);
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
      y = 0.6 + ((i * 13) % 59) / 10;
    } else if (spec.kind === 'mist') {
      const r = 14 + ((i * 7) % 8);
      x = Math.cos(a) * r;
      z = Math.sin(a) * r - 2;
      y = -2.2 + ((i * 5) % 18) / 10;
    } else {
      x = 9.8 + (((i * 11) % 10) - 5) * 0.12;
      z = 4.3 + (((i * 7) % 10) - 5) * 0.12;
      y = 0.8 + ((i * 3) % 12) / 10;
    }
    base[i * 3] = x;
    base[i * 3 + 1] = y;
    base[i * 3 + 2] = z;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
    sizes[i] = spec.size * (0.75 + ((i * 5) % 7) / 10);
    alphas[i] = spec.alpha;
    phase[i] = i * 0.37 + seed;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
  const mat = new THREE.ShaderMaterial({
    vertexShader: POINT_VERT,
    fragmentShader: POINT_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    fog: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.name = `ambient_${spec.kind}`;
  return { points, base, phase };
}

export function createAmbientParticles(tide: ParticleTide): AmbientParticleHandle {
  const group = new THREE.Group();
  group.name = 'ambient_particles';

  const pollenCount = tide === 'haven' ? 82 : 88;
  const mistCount = tide === 'haven' ? 34 : 40;
  const sparkCount = tide === 'haven' ? 28 : 0;

  const pollen = buildPoints({
    count: pollenCount,
    color: tide === 'haven' ? 0xffe2a0 : 0xffd27a,
    size: 7,
    alpha: 0.55,
    kind: 'pollen',
  }, 0.4);
  const mist = buildPoints({
    count: mistCount,
    color: tide === 'haven' ? 0xe7e2f4 : 0xf3e2c4,
    size: 16,
    alpha: 0.22,
    kind: 'mist',
  }, 1.7);
  group.add(pollen.points, mist.points);

  let sparks: ReturnType<typeof buildPoints> | null = null;
  if (sparkCount > 0) {
    sparks = buildPoints({
      count: sparkCount,
      color: 0xff9a3a,
      size: 6,
      alpha: 0.7,
      kind: 'spark',
    }, 2.2);
    group.add(sparks.points);
  }

  const systems = [pollen, mist, ...(sparks ? [sparks] : [])];

  return {
    group,
    pollenCount,
    mistCount,
    sparkCount,
    update(_dt, timeSec) {
      for (const sys of systems) {
        const pos = sys.points.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = pos.array as Float32Array;
        const kind = sys.points.name;
        for (let i = 0; i < sys.phase.length; i++) {
          const ph = sys.phase[i];
          const bx = sys.base[i * 3];
          const by = sys.base[i * 3 + 1];
          const bz = sys.base[i * 3 + 2];
          if (kind === 'ambient_spark') {
            const rise = (timeSec * 0.55 + ph) % 2.4;
            arr[i * 3] = bx + Math.sin(timeSec * 1.4 + ph) * 0.25;
            arr[i * 3 + 1] = by + rise;
            arr[i * 3 + 2] = bz + Math.cos(timeSec * 1.1 + ph) * 0.18;
          } else if (kind === 'ambient_mist') {
            const rise = (timeSec * 0.22 + ph) % 2.8;
            arr[i * 3] = bx + Math.sin(timeSec * 0.25 + ph) * 0.8;
            arr[i * 3 + 1] = by + rise;
            arr[i * 3 + 2] = bz + Math.cos(timeSec * 0.2 + ph) * 0.6;
          } else {
            arr[i * 3] = bx + Math.sin(timeSec * 0.18 + ph) * 1.1;
            arr[i * 3 + 1] = by + Math.sin(timeSec * 0.35 + ph * 1.3) * 0.35;
            arr[i * 3 + 2] = bz + Math.cos(timeSec * 0.15 + ph) * 0.9;
          }
        }
        pos.needsUpdate = true;
      }
    },
    dispose() {
      for (const sys of systems) {
        sys.points.geometry.dispose();
        (sys.points.material as THREE.Material).dispose();
      }
      group.clear();
    },
  };
}

interface SlashSlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  duration: number;
  facing: number;
}

export function createSlashArcPool(capacity = 8): SlashArcPool {
  const group = new THREE.Group();
  group.name = 'slash_arc_pool';
  const slots: SlashSlot[] = [];
  const geo = new THREE.RingGeometry(0.55, 1.35, 18, 1, -0.85, 1.7);

  for (let i = 0; i < capacity; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x8fe8ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.rotation.x = -Math.PI / 2;
    group.add(mesh);
    slots.push({ mesh, mat, life: 0, duration: 0.18, facing: 0 });
  }

  let cursor = 0;
  return {
    group,
    capacity,
    play(x, z, facing, classId) {
      const slot = slots[cursor % slots.length];
      cursor += 1;
      slot.life = slot.duration;
      slot.facing = facing;
      slot.mesh.visible = true;
      slot.mesh.position.set(x + Math.sin(facing) * 0.7, 0.85, z + Math.cos(facing) * 0.7);
      slot.mesh.rotation.z = -facing;
      slot.mat.color.setHex(CLASS_SLASH[classId] ?? 0xffe2a0);
      slot.mat.opacity = 0.9;
      slot.mesh.scale.setScalar(0.75);
    },
    update(dt) {
      for (const slot of slots) {
        if (slot.life <= 0) continue;
        slot.life = Math.max(0, slot.life - dt);
        const t = 1 - slot.life / slot.duration;
        slot.mat.opacity = 0.9 * (1 - t);
        slot.mesh.scale.setScalar(0.75 + t * 0.7);
        slot.mesh.rotation.z = -slot.facing + t * 0.55;
        if (slot.life <= 0) slot.mesh.visible = false;
      }
    },
    dispose() {
      geo.dispose();
      for (const slot of slots) slot.mat.dispose();
      group.clear();
    },
  };
}

export class HitStopController {
  readonly durationMs: number;
  readonly cooldownMs: number;
  private remainingMs = 0;
  private cooldownRemainingMs = 0;

  constructor(durationMs = 35, cooldownMs = 120) {
    this.durationMs = durationMs;
    this.cooldownMs = cooldownMs;
  }

  trigger(): boolean {
    if (this.cooldownRemainingMs > 0 || this.remainingMs > 0) return false;
    this.remainingMs = this.durationMs;
    this.cooldownRemainingMs = this.cooldownMs;
    return true;
  }

  /** Advance real time. Returns visual delta seconds (0 while frozen). */
  update(dtSec: number): number {
    const dtMs = Math.max(0, dtSec) * 1000;
    if (this.cooldownRemainingMs > 0) {
      this.cooldownRemainingMs = Math.max(0, this.cooldownRemainingMs - dtMs);
    }
    if (this.remainingMs > 0) {
      if (dtMs <= this.remainingMs) {
        this.remainingMs = Math.max(0, this.remainingMs - dtMs);
        return 0;
      }
      const leftoverMs = dtMs - this.remainingMs;
      this.remainingMs = 0;
      return Math.max(0, leftoverMs / 1000);
    }
    return Math.max(0, dtSec);
  }

  getRemainingMs(): number {
    return this.remainingMs;
  }

  isFrozen(): boolean {
    return this.remainingMs > 0;
  }
}
