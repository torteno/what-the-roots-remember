// Defensive geometry repair. A single zero-length or NaN vertex normal makes the lighting shader
// output NaN; the HalfFloat bloom mip chain then spreads that NaN across the whole frame, turning
// the screen black. After content from other modules is built we scan meshes once and replace bad
// normals with +Y, logging which mesh needed it so the owner can fix the source geometry.
import * as THREE from 'three';

/** Repair zero/NaN normals under `root`. Returns the names of the meshes that needed fixing. */
export function sanitizeNormals(root: THREE.Object3D): string[] {
  const fixed: string[] = [];
  const seen = new Set<THREE.BufferGeometry>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry || seen.has(mesh.geometry)) return;
    seen.add(mesh.geometry);
    const n = mesh.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (!n || (n as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return;
    let bad = 0;
    for (let i = 0; i < n.count; i++) {
      const x = n.getX(i), y = n.getY(i), z = n.getZ(i);
      const l = x * x + y * y + z * z;
      if (!(l > 1e-12)) {
        // catches 0 and NaN alike
        n.setXYZ(i, 0, 1, 0);
        bad++;
      }
    }
    if (bad) {
      n.needsUpdate = true;
      fixed.push(`${mesh.name || mesh.type}(${bad})`);
    }
  });
  return fixed;
}
