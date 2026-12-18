// PropHandle helper (see PropHandle docs in ../types.ts).
import type * as THREE from 'three';
import type { PropHandle } from '../types';

export function makeProp(object: THREE.Object3D, apply: (v: number) => void, initial: number): PropHandle {
  let value = initial;
  apply(initial);
  return {
    object,
    set(v: number) {
      value = Math.min(1, Math.max(0, v));
      apply(value);
    },
    get value() {
      return value;
    },
  };
}
