import * as THREE from 'three';
import type { CityCollider } from './types';

export interface SpatialHit {
  collider: CityCollider;
  nx: number;
  nz: number;
  penetration: number;
}

/**
 * Uniform 2D spatial hash grid for 3D-bounded CityColliders.
 * Stores direct integer indices to avoid Map lookups inside the hot collision loop.
 */
export class SpatialColliderGrid {
  private readonly cellSize: number;
  private readonly colliders: CityCollider[];
  private readonly cells = new Map<number, number[]>();
  private readonly visitedStamp: Uint32Array;
  private stamp = 0;

  constructor(colliders: CityCollider[], cellSize = 48) {
    this.cellSize = cellSize;
    this.colliders = colliders;
    this.visitedStamp = new Uint32Array(colliders.length);

    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      const minCX = Math.floor(c.minX / cellSize);
      const maxCX = Math.floor(c.maxX / cellSize);
      const minCZ = Math.floor(c.minZ / cellSize);
      const maxCZ = Math.floor(c.maxZ / cellSize);
      for (let cx = minCX; cx <= maxCX; cx++) {
        for (let cz = minCZ; cz <= maxCZ; cz++) {
          const key = SpatialColliderGrid.hash(cx, cz);
          let list = this.cells.get(key);
          if (!list) {
            list = [];
            this.cells.set(key, list);
          }
          list.push(i);
        }
      }
    }
  }

  private static hash(cx: number, cz: number): number {
    return ((cx + 2048) << 12) | ((cz + 2048) & 0xfff);
  }

  private nextStamp(): number {
    this.stamp += 1;
    if (this.stamp === 0xffffffff) {
      this.visitedStamp.fill(0);
      this.stamp = 1;
    }
    return this.stamp;
  }

  public resolveCircle(
    x: number,
    z: number,
    radius: number,
    bodyMinY: number,
    bodyMaxY: number,
    defaultBaseY: number | undefined,
    onHit: (hit: SpatialHit) => void,
    ignoreCarOnly = false
  ): void {
    const minCX = Math.floor((x - radius) / this.cellSize);
    const maxCX = Math.floor((x + radius) / this.cellSize);
    const minCZ = Math.floor((z - radius) / this.cellSize);
    const maxCZ = Math.floor((z + radius) / this.cellSize);
    const currentStamp = this.nextStamp();

    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const list = this.cells.get(SpatialColliderGrid.hash(cx, cz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const idx = list[i];
          if (this.visitedStamp[idx] === currentStamp) continue;
          this.visitedStamp[idx] = currentStamp;

          const c = this.colliders[idx];
          if (ignoreCarOnly && c.carOnly) continue;
          if (
            x + radius < c.minX ||
            x - radius > c.maxX ||
            z + radius < c.minZ ||
            z - radius > c.maxZ
          ) {
            continue;
          }

          const colBaseY = c.baseY ?? defaultBaseY;
          const colMaxY =
            c.maxY ??
            (colBaseY !== undefined
              ? colBaseY + (c.kind === 'pylon' ? 12 : c.kind === 'building' ? 14 : 4.5)
              : undefined);

          if (colMaxY !== undefined && bodyMinY > colMaxY) continue;
          if (colBaseY !== undefined && bodyMaxY < colBaseY) continue;

          if (c.radius !== undefined && c.cx !== undefined && c.cz !== undefined) {
            const dx = x - c.cx;
            const dz = z - c.cz;
            const dist = Math.hypot(dx, dz);
            const minDist = c.radius + radius;
            if (dist < minDist) {
              const nx = dist > 0.001 ? dx / dist : 0;
              const nz = dist > 0.001 ? dz / dist : 1;
              onHit({ collider: c, nx, nz, penetration: minDist - dist });
            }
            continue;
          }

          if (
            c.cx !== undefined &&
            c.cz !== undefined &&
            c.halfW !== undefined &&
            c.halfD !== undefined
          ) {
            const rot = c.rotY ?? 0;
            // Matches Three.js rotation.y = rot (world = R_y(rot) * local, local = R_y(-rot) * world)
            const cosR = Math.cos(rot);
            const sinR = Math.sin(rot);
            const relX = x - c.cx;
            const relZ = z - c.cz;
            const lx = relX * cosR - relZ * sinR;
            const lz = relX * sinR + relZ * cosR;
            const clampedX = THREE.MathUtils.clamp(lx, -c.halfW, c.halfW);
            const clampedZ = THREE.MathUtils.clamp(lz, -c.halfD, c.halfD);
            const dlx = lx - clampedX;
            const dlz = lz - clampedZ;
            const distSq = dlx * dlx + dlz * dlz;
            if (distSq < radius * radius) {
              const dist = Math.sqrt(distSq);
              let lnx = 0;
              let lnz = 1;
              let push = radius - dist;
              if (dist > 0.0001) {
                lnx = dlx / dist;
                lnz = dlz / dist;
              } else {
                const ox = c.halfW - Math.abs(lx);
                const oz = c.halfD - Math.abs(lz);
                if (ox < oz) {
                  lnx = lx >= 0 ? 1 : -1;
                  lnz = 0;
                  push = ox + radius;
                } else {
                  lnx = 0;
                  lnz = lz >= 0 ? 1 : -1;
                  push = oz + radius;
                }
              }
              const nx = lnx * cosR + lnz * sinR;
              const nz = -lnx * sinR + lnz * cosR;
              onHit({ collider: c, nx, nz, penetration: push });
            }
          }
        }
      }
    }
  }
}
