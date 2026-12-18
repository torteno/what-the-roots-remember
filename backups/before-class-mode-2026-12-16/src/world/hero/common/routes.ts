// Debug registry of the walk routes the story uses (stairs, decks, walkway, cascade...), recorded while
// building so a probe can walk them with world.groundAt / world.collide and report holes or invisible
// walls. Exposed as globalThis.__heroRoutes (debug only; tiny).
import * as THREE from 'three';

export const ROUTES: Record<string, THREE.Vector3[]> = {};

export function addRoute(name: string, ...parts: THREE.Vector3[][]) {
  (ROUTES[name] ??= []).push(...parts.flat().map((p) => p.clone()));
}

/** points along a circular arc around `c` at radius r and height y, from a0 to a1 (radians, signed sweep) */
export function arcPts(c: THREE.Vector3, r: number, y: number, a0: number, a1: number, step = 0.6): THREE.Vector3[] {
  const n = Math.max(1, Math.ceil((Math.abs(a1 - a0) * r) / step));
  const out: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push(new THREE.Vector3(c.x + Math.cos(a) * r, y, c.z + Math.sin(a) * r));
  }
  return out;
}

/** sample a helix stair from y0 to y1 (either direction) via its at(y) */
export function stairPts(S: { at(y: number): THREE.Vector3 }, y0: number, y1: number, step = 0.25): THREE.Vector3[] {
  const n = Math.max(1, Math.ceil(Math.abs(y1 - y0) / step));
  const out: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) out.push(S.at(y0 + ((y1 - y0) * i) / n).clone());
  return out;
}

/** shortest signed angular sweep from a0 to a1 */
export const sweep = (a0: number, a1: number) => Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
