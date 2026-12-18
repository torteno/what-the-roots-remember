// Festival food and drink the player really eats: each item is a small model in the hand that visibly shrinks
// (a cake loses a wedge, a cup empties), an arm that lifts it to the mouth, and an effect that follows you around
// for a little while afterwards.
import * as THREE from 'three';
import { audio } from '../audio';
import { getEngine } from '../core/engine';
import { clamp } from '../core/math';
import { subtitles } from '../ui/overlay';
import { input } from '../core/input';
import type { Story } from '../story/runtime';
import type { FestHud } from './hud';
import { FOODS, type FoodId } from './text';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const RGB: Record<FoodId, string> = { cake: '205, 238, 255', nuts: '255, 178, 104', cordial: '196, 160, 255', fizz: '178, 240, 255', tea: '127, 240, 220' };

interface Plate {
  obj: THREE.Group;
  /** 3 = untouched … 0 = gone */
  left(n: number): void;
  dispose(): void;
}

// ---------------------------------------------------------------- models
function model(id: FoodId): Plate {
  const g = new THREE.Group();
  const mats: THREE.Material[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const mat = (color: number, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...o });
    mats.push(m);
    return m;
  };
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, p = V3(), r?: THREE.Euler) => {
    geos.push(geo);
    const me = new THREE.Mesh(geo, m);
    me.position.copy(p);
    if (r) me.rotation.copy(r);
    me.castShadow = true;
    g.add(me);
    return me;
  };
  let left: (n: number) => void = () => {};
  if (id === 'cake') {
    const leaf = mat(0x46603a, { side: THREE.DoubleSide }), sponge = mat(0xc98d4c), glaze = mat(0xdff1ff, { emissive: 0x9fd8ee, emissiveIntensity: 0.7, roughness: 0.2, metalness: 0.5 });
    add(new THREE.CircleGeometry(0.085, 12), leaf, V3(0, -0.002, 0), new THREE.Euler(-Math.PI / 2, 0, 0));
    const stages: THREE.Group[] = [];
    for (const k of [0.34, 0.68, 1]) {
      const st = new THREE.Group();
      const th = Math.PI * 2 * k;
      for (const [r, hh, y, m] of [[0.062, 0.045, 0.024, sponge], [0.064, 0.014, 0.053, glaze]] as const) {
        const geo = new THREE.CylinderGeometry(r, r * 1.02, hh, 22, 1, false, 0, th);
        geos.push(geo);
        const me = new THREE.Mesh(geo, m);
        me.position.y = y;
        st.add(me);
        if (k < 1)
          // the bitten faces
          for (const a of [0, th]) {
            const f = new THREE.PlaneGeometry(r, hh);
            geos.push(f);
            const fm = new THREE.Mesh(f, m);
            fm.position.set((Math.sin(a) * r) / 2, y, (Math.cos(a) * r) / 2);
            fm.rotation.y = a - Math.PI / 2;
            (fm.material as THREE.Material).side = THREE.DoubleSide;
            st.add(fm);
          }
      }
      stages.push(st);
      g.add(st);
    }
    left = (n) => stages.forEach((s, i) => (s.visible = i === n - 1));
  } else if (id === 'nuts') {
    const cone = mat(0x7b5a34, { side: THREE.DoubleSide }), nut = mat(0x8a4a22, { emissive: 0xff6a1e, emissiveIntensity: 0.35, roughness: 0.5 });
    add(new THREE.ConeGeometry(0.055, 0.13, 12, 1, true), cone, V3(0, 0, 0), new THREE.Euler(Math.PI, 0, 0));
    const nuts = [[0, 0.07, 0], [0.026, 0.06, 0.014], [-0.026, 0.06, 0.01], [0.004, 0.06, -0.028], [0.02, 0.085, -0.012], [-0.014, 0.088, 0.012]].map((p) => add(new THREE.IcosahedronGeometry(0.02, 1), nut, V3(p[0], p[1], p[2])));
    left = (n) => nuts.forEach((m, i) => (m.visible = i < n * 2));
  } else {
    const cupC = id === 'tea' ? 0x9b7455 : id === 'fizz' ? 0xcfe4ee : 0x6b4a33;
    const liquid = id === 'tea' ? 0x3fbfa6 : id === 'fizz' ? 0xc9f4ff : 0x8a5cff;
    const cup = mat(cupC, id === 'fizz' ? { roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.55, side: THREE.DoubleSide } : { side: THREE.DoubleSide, roughness: 0.85 });
    const liq = mat(liquid, { emissive: liquid, emissiveIntensity: 1.3, roughness: 0.2 });
    const tall = id === 'fizz' ? 0.15 : id === 'tea' ? 0.075 : 0.1;
    const r0 = id === 'tea' ? 0.062 : 0.042, r1 = id === 'tea' ? 0.034 : 0.034;
    add(new THREE.CylinderGeometry(r0, r1, tall, 18, 1, true), cup, V3(0, tall / 2, 0));
    add(new THREE.CircleGeometry(r1, 16), cup, V3(0, 0.002, 0), new THREE.Euler(-Math.PI / 2, 0, 0));
    if (id !== 'fizz') add(new THREE.TorusGeometry(r0, 0.004, 6, 22), cup, V3(0, tall, 0), new THREE.Euler(Math.PI / 2, 0, 0));
    const body = add(new THREE.CylinderGeometry(r0 * 0.9, r1 * 0.9, tall * 0.88, 16), liq, V3(0, tall * 0.46, 0));
    left = (n) => {
      const k = n / 3;
      body.visible = n > 0;
      body.scale.y = Math.max(0.05, k);
      body.position.y = tall * 0.03 + (tall * 0.88 * k) / 2;
    };
  }
  left(3);
  return {
    obj: g,
    left,
    dispose: () => {
      g.removeFromParent();
      for (const x of geos) x.dispose();
      for (const x of mats) x.dispose();
    },
  };
}

// ---------------------------------------------------------------- eating
export class Feast {
  private plate: Plate | null = null;
  item: FoodId | null = null;
  private bites = 0;
  private k = 0; // hand-to-mouth weight
  private hold = 0; // holding-it weight
  private biting = false;
  private off: () => void;
  private removeUse: (() => void) | null = null;
  readonly tasted = new Set<FoodId>();
  onTasted: (id: FoodId, first: boolean) => void = () => {};
  private fx: { id: FoodId; t: number; dur: number }[] = [];
  private acc = 0;
  private view = false;

  constructor(
    private s: Story,
    private hud: FestHud,
  ) {
    // after the story tick (0) has posed the rig, before the world and the camera
    const off = getEngine().onUpdate((dt) => this.update(dt), 6);
    const poke = (e: PointerEvent) => {
      if (this.view && !(e.target as HTMLElement)?.closest?.('button')) this.poked = true;
    };
    window.addEventListener('pointerdown', poke);
    this.off = () => {
      off();
      window.removeEventListener('pointerdown', poke);
    };
  }

  get busy() {
    return this.biting;
  }

  /** put an item in the player's hand */
  give(id: FoodId) {
    this.drop();
    this.item = id;
    this.bites = 0;
    this.plate = model(id);
    const rig = this.s.player.rig as unknown as { attach?(o: THREE.Object3D, b: string, off?: THREE.Vector3): void };
    rig.attach?.(this.plate.obj, 'handR', V3(0, -0.075, 0.035));
    this.hud.holding(FOODS[id].name, 3, 3, RGB[id]);
    audio.sfx('pickup_flower', { volume: 0.5 });
    const s = this.s;
    const drink = FOODS[id].verb === 'sip';
    this.removeUse = s.addInteract({
      id: 'fest_eat',
      label: drink ? `Drink the ${FOODS[id].name.toLowerCase()}` : `Eat the ${FOODS[id].name.toLowerCase()}`,
      pos: () => s.player.pos,
      radius: 3,
      priority: -3,
      markerRange: 0,
      enabled: () => !!this.item && !this.biting,
      onInteract: () => this.bite(),
    });
  }

  drop() {
    this.removeUse?.();
    this.removeUse = null;
    this.s.interact.remove('fest_eat');
    this.plate?.dispose();
    this.plate = null;
    this.item = null;
    this.hud.holding(null);
  }

  /** one mouthful; the camera comes round to your face, and stays while you keep eating */
  async bite(): Promise<void> {
    const s = this.s, id = this.item;
    if (!id || this.biting || !this.plate) return;
    const f = FOODS[id];
    this.biting = true;
    s.hud.clearHint();
    const ctl = s.player.control;
    s.player.control = false;
    try {
      if (!this.view) {
        this.view = true;
        const p = s.player;
        const head = p.headPos();
        const cands = [0.62, -0.62, 1.15, -1.15].map((a) => {
          const pos = V3(head.x + Math.sin(p.yaw + a) * 1.75, head.y + 0.02, head.z + Math.cos(p.yaw + a) * 1.75);
          const safe = s.clearShot(pos, head);
          return { pos: safe, room: safe.distanceTo(head) - Math.abs(a) * 0.1 };
        });
        cands.sort((a, b) => b.room - a.room);
        void s.dir.move({ pos: cands[0].pos, look: head.clone().add(V3(0, -0.16, 0)), fov: 40 }, 0.65, 'power2.inOut');
        await s.wait(0.4);
      }
      await s.tweens.to(0.38, (k) => (this.k = k), { ease: 'power2.out' });
      const sip = f.verb === 'sip';
      audio.sfx(sip ? 'water_pour' : 'grind', { volume: sip ? 0.28 : 0.35, pitch: sip ? 1.7 : 1.9 });
      this.bites++;
      const left = 3 - this.bites;
      if (!this.plate) return; // the festival closed mid-bite
      this.plate.left(left);
      this.hud.holding(f.name, left, 3, RGB[id]);
      this.crumbs(id);
      subtitles.show(f.bites[this.bites - 1], { style: 'story', duration: 3 });
      await s.wait(sip ? 0.75 : 0.4);
      await s.tweens.to(0.42, (k) => (this.k = 1 - k), { ease: 'power2.inOut' });
      if (left === 0) {
        await s.wait(0.9);
        if (!this.plate) return;
        const first = !this.tasted.has(id);
        this.tasted.add(id);
        this.drop();
        this.start(id);
        this.onTasted(id, first);
        await s.wait(0.5);
        this.leaveView();
      } else {
        // hold the close-up for another mouthful; walking off ends it
        // (the key has to be read inside the frame: it is cleared before an awaiting caller runs again)
        let t = 0, again = false;
        this.poked = false;
        await s.until(() => {
          t += s.realDt;
          if (Math.hypot(input.move.x, input.move.y) > 0.3) return true;
          again = input.pressed('interact') || this.poked;
          return again || t > 3.2;
        });
        if (again) {
          this.biting = false;
          s.player.control = ctl;
          return await this.bite();
        }
        this.leaveView();
      }
    } finally {
      this.biting = false;
      this.k = 0;
      s.player.control = ctl;
    }
  }
  /** a click / tap during the close-up also takes the next mouthful */
  poked = false;

  private leaveView() {
    this.view = false;
    if (this.s.dir.active && !this.s.dir.inCutscene) this.s.dir.release(0.8);
  }

  private mouth() {
    const p = this.s.player;
    return p.headPos().add(V3(Math.sin(p.yaw) * 0.16, -0.02, Math.cos(p.yaw) * 0.16));
  }
  private crumbs(id: FoodId) {
    const w = this.s.world, m = this.mouth();
    if (id === 'cake') w.burst('silver', m, 12);
    else if (id === 'nuts') w.burst('embers', m, 10);
    else if (id === 'cordial') w.burst('pollen', m, 10, 0xb79cff);
    else if (id === 'fizz') w.burst('silver', m, 16, 0xbff2ff);
    else w.burst('pollen', m, 12, 0x7ff0dc);
  }

  // ---------------------------------------------------------------- afterglow
  private start(id: FoodId) {
    const s = this.s;
    this.fx = this.fx.filter((f) => (f.id === id ? (this.end(f.id), false) : true));
    const dur = { cake: 26, nuts: 22, cordial: 18, fizz: 13, tea: 30 }[id];
    this.fx.push({ id, t: 0, dur });
    const post = getEngine().post;
    if (id === 'cake') {
      s.player.walkSpeed = 3.5 * 1.22;
      s.player.runSpeed = this.baseRun * 1.15;
      audio.sfx('sparkle', { volume: 0.6 });
    } else if (id === 'nuts') {
      s.player.rig.setGlow(0.5, 0xffa04a);
      audio.sfx('fire_crackle', { volume: 0.4 });
    } else if (id === 'cordial') {
      s.heart.force(52, 0.7);
      s.player.rig.setGlow(0.6, 0xb79cff);
      audio.sfx('breath_relief', { volume: 0.45 });
    } else if (id === 'fizz') {
      post.setChromatic(0.0042);
      audio.sfx('shimmer', { volume: 0.6 });
    } else {
      audio.sfx('bloom', { volume: 0.45 });
    }
  }
  private end(id: FoodId) {
    const s = this.s, post = getEngine().post;
    if (id === 'cake') (s.player.walkSpeed = 3.5), (s.player.runSpeed = this.baseRun);
    else if (id === 'nuts') s.player.rig.setGlow(0.25, 0xa5f3fc);
    else if (id === 'cordial') s.heart.force(null), s.player.rig.setGlow(0.25, 0xa5f3fc);
    else if (id === 'fizz') post.setChromatic(0);
    else s.world.setMossGlow(this.baseMoss);
  }
  baseRun = 5.8;
  baseMoss = 0.5;

  // ---------------------------------------------------------------- per frame
  private update(dt: number) {
    this.pose(dt);
    this.hud.quiet(this.s.dlg.active || this.view || this.s.dir.inCutscene || this.s.minigameActive);
    if (dt <= 0) return;
    const s = this.s;
    this.acc += dt;
    const spray = this.acc > 0.16;
    if (spray) this.acc = 0;
    for (const f of [...this.fx]) {
      f.t += dt;
      const env = clamp(Math.min(f.t / 2, (f.dur - f.t) / 4));
      if (f.id === 'tea') s.world.setMossGlow(this.baseMoss + 1.9 * env);
      if (f.id === 'fizz') getEngine().post.setChromatic(0.0042 * env * (0.7 + 0.3 * Math.sin(f.t * 2.1)));
      if (spray && !s.dir.inCutscene) {
        const p = s.player.pos;
        if (f.id === 'cake' && s.player.moving) s.world.burst('silver', V3(p.x, p.y + 0.15, p.z), 3);
        else if (f.id === 'nuts' && Math.random() < 0.35) s.world.burst('embers', V3(p.x, p.y + 1.1, p.z), 2);
        else if (f.id === 'fizz' && Math.random() < 0.5) s.world.burst('silver', V3(p.x, p.y + 1.5, p.z), 2, 0xbff2ff);
        else if (f.id === 'tea' && Math.random() < 0.4) s.world.burst('pollen', V3(p.x, p.y + 0.1, p.z), 3, 0x7ff0dc);
      }
      if (f.t >= f.dur) {
        this.end(f.id);
        this.fx.splice(this.fx.indexOf(f), 1);
      }
    }
  }

  /** right arm: forearm up carrying the plate, and up to the mouth for a bite (over whatever the rig is doing) */
  private pose(dt: number) {
    const want = this.item ? 1 : 0;
    this.hold += (want - this.hold) * (1 - Math.exp(-7 * Math.max(0, dt)));
    const w = Math.max(this.hold, this.k);
    if (w < 0.01) return;
    const rig = this.s.player.rig as unknown as { getBone?(n: string): THREE.Bone };
    const hand = rig.getBone?.('handR');
    const fore = hand?.parent as THREE.Bone | undefined, arm = fore?.parent as THREE.Bone | undefined, head = rig.getBone?.('head');
    if (!hand || !fore || !arm) return;
    const k = this.k;
    const L = THREE.MathUtils.lerp;
    const set = (b: THREE.Bone, x: number, y: number, z: number) => {
      b.rotation.set(L(b.rotation.x, x, w), L(b.rotation.y, y, w), L(b.rotation.z, z, w));
      b.updateMatrix();
    };
    // carried at the waist → lifted in front of the mouth
    set(arm, L(-0.28, -0.98, k), L(0.35, 0.62, k), L(-0.06, 0.1, k));
    set(fore, L(-1.5, -2.12, k), 0, 0);
    set(hand, L(0.1, -0.15, k), 0, 0);
    if (head && k > 0.01) {
      head.rotation.x += 0.12 * k * (this.item && FOODS[this.item].verb === 'sip' ? -1.4 : 1);
      head.updateMatrix();
    }
  }

  dispose() {
    this.off();
    for (const f of this.fx) this.end(f.id);
    this.fx = [];
    this.drop();
  }
}
