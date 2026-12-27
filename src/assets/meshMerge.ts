import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Merge static meshes that share a material into single draw calls.
 * Meshes (and their subtrees) whose name is in skipNames are left untouched
 * so animated pieces (waterfall sheets, mist puffs, airships, trains) keep
 * their own transforms. Merged meshes keep the cast/receive shadow flags.
 */
export function mergeStaticMeshes(root: THREE.Object3D, skipNames: ReadonlySet<string> = new Set()): void {
  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();

  interface Bucket {
    material: THREE.Material;
    cast: boolean;
    receive: boolean;
    geos: THREE.BufferGeometry[];
    meshes: THREE.Mesh[];
  }
  const buckets = new Map<string, Bucket>();

  const visit = (o: THREE.Object3D): void => {
    for (const child of o.children) {
      if (skipNames.has(child.name)) continue;
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh && !Array.isArray(mesh.material)) {
        const mat = mesh.material as THREE.Material;
        const key = mat.uuid + '|' + (mesh.castShadow ? 1 : 0) + (mesh.receiveShadow ? 1 : 0);
        let b = buckets.get(key);
        if (!b) {
          b = { material: mat, cast: mesh.castShadow, receive: mesh.receiveShadow, geos: [], meshes: [] };
          buckets.set(key, b);
        }
        let g = mesh.geometry.clone();
        if (g.index) g = g.toNonIndexed();
        // drop attributes other than position/normal/uv/color for safe merging
        for (const name of Object.keys(g.attributes)) {
          if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
        }
        g.morphAttributes = {};
        const rel = new THREE.Matrix4().multiplyMatrices(invRoot, mesh.matrixWorld);
        g.applyMatrix4(rel);
        b.geos.push(g);
        b.meshes.push(mesh);
      }
      visit(child);
    }
  };
  visit(root);

  for (const b of buckets.values()) {
    if (b.meshes.length < 2) {
      for (const g of b.geos) g.dispose();
      continue;
    }
    const merged = mergeGeometries(b.geos, false);
    for (const g of b.geos) g.dispose();
    if (!merged) continue;
    for (const m of b.meshes) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    const mesh = new THREE.Mesh(merged, b.material);
    mesh.name = 'merged_static';
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.receive;
    root.add(mesh);
  }
}
