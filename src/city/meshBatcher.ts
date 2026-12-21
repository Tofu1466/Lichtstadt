import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface BatchStats {
  sourceMeshes: number;
  mergedMeshes: number;
  skippedMeshes: number;
  buckets: number;
  disposedGeos: number;
}

export interface BatchOptions {
  /** Spatial bucket size in world units (0 = global merge across the whole root). */
  cellSize?: number;
  /** Objects (and their entire subtrees) that must never be merged. */
  skipObjects?: Set<THREE.Object3D>;
  /** Optional list to append newly created merged BufferGeometries for disposal. */
  disposables?: Array<{ dispose: () => void }>;
}

export interface BatchResult {
  stats: BatchStats;
  batchGroup: THREE.Group;
  dispose: () => void;
}

interface Candidate {
  mesh: THREE.Mesh;
  material: THREE.Material;
  localMatrix: THREE.Matrix4;
  attrKey: string;
  bucketKey: string;
}

const _mat4 = new THREE.Matrix4();
const _center = new THREE.Vector3();

function getAttrKey(geo: THREE.BufferGeometry): string {
  const keys = Object.keys(geo.attributes).sort();
  return keys.map((k) => `${k}:${geo.attributes[k].itemSize}`).join(',');
}

function isObjectTreeVisible(obj: THREE.Object3D, root: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    if (cur === root) break;
    cur = cur.parent;
  }
  return true;
}

/**
 * Merges static meshes under `root` grouped by material, shadow flags,
 * renderOrder, layers, vertex attribute layout, and optional spatial cell.
 * Preserves exact visuals, materials (including animated shared material uniforms/colors),
 * shadow casting/receiving, and dynamic subtrees.
 */
export function batchStaticMeshes(
  root: THREE.Group,
  options: BatchOptions = {}
): BatchResult {
  const cellSize = options.cellSize ?? 0;
  const skipObjects = options.skipObjects;
  const createdGeos: THREE.BufferGeometry[] = [];
  const batchGroup = new THREE.Group();
  batchGroup.name = 'static_mesh_batch';

  root.updateMatrixWorld(true);
  const invRoot = root.matrixWorld.clone().invert();

  const stats: BatchStats = {
    sourceMeshes: 0,
    mergedMeshes: 0,
    skippedMeshes: 0,
    buckets: 0,
    disposedGeos: 0,
  };

  const candidates: Candidate[] = [];
  const buckets = new Map<string, Candidate[]>();

  const visit = (obj: THREE.Object3D, inSkippedSubtree: boolean) => {
    if (obj === batchGroup) return;
    const skipThis =
      inSkippedSubtree ||
      obj.userData?.noBatch === true ||
      (skipObjects != null && skipObjects.has(obj));

    const maybeMesh = obj as THREE.Mesh;
    if (maybeMesh.isMesh) {
      const isSpecial =
        (obj as THREE.InstancedMesh).isInstancedMesh === true ||
        (obj as THREE.SkinnedMesh).isSkinnedMesh === true;
      const mat = maybeMesh.material;
      const geo = maybeMesh.geometry;
      const hasMorphs =
        geo != null &&
        geo.morphAttributes != null &&
        Object.keys(geo.morphAttributes).length > 0;

      if (
        skipThis ||
        isSpecial ||
        !geo ||
        !geo.attributes.position ||
        !geo.attributes.normal ||
        hasMorphs ||
        !mat ||
        Array.isArray(mat) ||
        !isObjectTreeVisible(obj, root)
      ) {
        stats.skippedMeshes++;
      } else {
        const localMatrix = _mat4.multiplyMatrices(invRoot, obj.matrixWorld).clone();
        // Negative determinant flips triangle winding; skip to keep normals & culling exact
        if (localMatrix.determinant() <= 0) {
          stats.skippedMeshes++;
        } else {
          let cellKey = '0,0';
          if (cellSize > 0) {
            if (!geo.boundingBox) geo.computeBoundingBox();
            if (geo.boundingBox) {
              geo.boundingBox.getCenter(_center);
            } else {
              _center.set(0, 0, 0);
            }
            _center.applyMatrix4(localMatrix);
            cellKey = `${Math.floor(_center.x / cellSize)},${Math.floor(_center.z / cellSize)}`;
          }

          const attrKey = getAttrKey(geo);
          const bucketKey = `${mat.uuid}|${maybeMesh.castShadow ? 1 : 0}|${
            maybeMesh.receiveShadow ? 1 : 0
          }|${maybeMesh.renderOrder}|${maybeMesh.layers.mask}|${attrKey}|${cellKey}`;

          const cand: Candidate = {
            mesh: maybeMesh,
            material: mat,
            localMatrix,
            attrKey,
            bucketKey,
          };
          candidates.push(cand);
          let list = buckets.get(bucketKey);
          if (!list) {
            list = [];
            buckets.set(bucketKey, list);
          }
          list.push(cand);
        }
      }
    }

    const children = obj.children;
    for (let i = 0; i < children.length; i++) {
      visit(children[i], skipThis);
    }
  };

  visit(root, false);

  const removedGeos = new Set<THREE.BufferGeometry>();
  const removedMeshes = new Set<THREE.Mesh>();

  for (const [, list] of buckets) {
    if (list.length < 2) {
      stats.skippedMeshes += list.length;
      continue;
    }

    const allIndexed = list.every((it) => it.mesh.geometry.index !== null);
    const prepared: THREE.BufferGeometry[] = [];
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const src = it.mesh.geometry;
      const g = allIndexed ? src.clone() : src.index ? src.toNonIndexed() : src.clone();
      g.applyMatrix4(it.localMatrix);
      prepared.push(g);
    }

    const merged = mergeGeometries(prepared, false);
    for (let i = 0; i < prepared.length; i++) {
      prepared[i].dispose();
    }

    if (!merged) {
      stats.skippedMeshes += list.length;
      continue;
    }

    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    createdGeos.push(merged);
    if (options.disposables) options.disposables.push(merged);

    const sample = list[0];
    const mergedMesh = new THREE.Mesh(merged, sample.material);
    mergedMesh.castShadow = sample.mesh.castShadow;
    mergedMesh.receiveShadow = sample.mesh.receiveShadow;
    mergedMesh.renderOrder = sample.mesh.renderOrder;
    mergedMesh.layers.mask = sample.mesh.layers.mask;
    mergedMesh.frustumCulled = true;
    batchGroup.add(mergedMesh);

    stats.buckets++;
    stats.mergedMeshes++;
    stats.sourceMeshes += list.length;

    for (let i = 0; i < list.length; i++) {
      const m = list[i].mesh;
      removedMeshes.add(m);
      removedGeos.add(m.geometry);
      if (m.parent) m.parent.remove(m);
    }
  }

  // Prune unnamed empty static groups so scene graph traversal stays fast
  const pruneEmpty = (obj: THREE.Object3D) => {
    for (let i = obj.children.length - 1; i >= 0; i--) {
      const ch = obj.children[i];
      if (ch === batchGroup) continue;
      if (skipObjects && skipObjects.has(ch)) continue;
      if (ch.userData?.noBatch === true) continue;
      pruneEmpty(ch);
      if (
        (ch as THREE.Group).isGroup &&
        ch.children.length === 0 &&
        !ch.name
      ) {
        obj.remove(ch);
      }
    }
  };
  pruneEmpty(root);

  // Add the batched meshes to root
  if (batchGroup.children.length > 0) {
    root.add(batchGroup);
  }

  // Safely dispose source geometries that are no longer referenced anywhere under root
  const stillReferenced = new Set<THREE.BufferGeometry>();
  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (m.isMesh && !removedMeshes.has(m) && m.geometry) {
      stillReferenced.add(m.geometry);
    }
  });

  for (const geo of removedGeos) {
    if (!stillReferenced.has(geo)) {
      geo.dispose();
      stats.disposedGeos++;
    }
  }

  return {
    stats,
    batchGroup,
    dispose: () => {
      for (const g of createdGeos) g.dispose();
    },
  };
}
