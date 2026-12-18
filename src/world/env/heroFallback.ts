// Minimal stand-in HeroContent used when the real hero content fails to build (so the game still
// boots) or when the sandbox runs with ?nohero=1 (environment work in isolation).
import * as THREE from 'three';
import type { HeroContent, HeroContext } from '../hero';
import { createCharacter } from '../hero/characters';
import type { MotherTreeHandle } from '../types';
import { HOME_TREE, MOTHER_TREE } from '../layout';

export function buildHeroFallback(ctx: HeroContext): HeroContent {
  const bark = new THREE.MeshStandardMaterial({ color: 0x6b3a26, roughness: 0.9 });
  const group = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(3, MOTHER_TREE.baseRadius, MOTHER_TREE.height, 24), bark);
  trunk.position.y = MOTHER_TREE.height / 2;
  group.add(trunk);
  ctx.scene.add(group);
  const home = new THREE.Mesh(new THREE.CylinderGeometry(1.5, HOME_TREE.baseRadius, HOME_TREE.height, 16), bark);
  home.position.set(HOME_TREE.pos.x, HOME_TREE.height / 2, HOME_TREE.pos.z);
  ctx.scene.add(home);
  ctx.collision.addBlocker({ kind: 'circle', x: 0, z: 0, r: MOTHER_TREE.baseRadius, y0: -5, y1: 200, tag: 'motherTree' });
  ctx.collision.addBlocker({ kind: 'circle', x: HOME_TREE.pos.x, z: HOME_TREE.pos.z, r: HOME_TREE.baseRadius, y0: -5, y1: 200 });
  let collapse = 0;
  const axis = new THREE.Vector3(-MOTHER_TREE.fallDir.z, 0, MOTHER_TREE.fallDir.x);
  const motherTree: MotherTreeHandle = {
    group,
    setVeins() {},
    setLeaves() {},
    setBloom() {},
    setDamage() {},
    shudder() {},
    async playCollapse(opts) {
      opts?.onSplit?.();
      collapse = 1;
      group.quaternion.setFromAxisAngle(axis, -Math.PI / 2);
      opts?.onImpact?.();
    },
    get collapseProgress() {
      return collapse;
    },
    setCollapsed() {
      collapse = 1;
      group.quaternion.setFromAxisAngle(axis, -Math.PI / 2);
    },
    reset() {
      collapse = 0;
      group.quaternion.identity();
    },
    getTopPlatformMatrix(out) {
      group.updateMatrixWorld();
      return out.copy(group.matrixWorld).multiply(new THREE.Matrix4().makeTranslation(0, MOTHER_TREE.platforms[2].y, 0));
    },
  };
  return {
    motherTree,
    createCharacter,
    createFlower(kind) {
      const colors = { violet: 0xa78bfa, red: 0xf87171, blue: 0x60a5fa, silver: 0xe5f3ff };
      return new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), new THREE.MeshStandardMaterial({ color: colors[kind], emissive: colors[kind], emissiveIntensity: 0.5 }));
    },
    setAmbientVillagers() {},
    update() {},
    anchors: {},
    props: {},
  };
}
