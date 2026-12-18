// A slow drift over the village at morning, behind the Story Together setup / join / waiting screens.
import { getEngine } from '../core/engine';

/** starts the drift; resolves to a stop function (safe to call before it resolves via the returned handle) */
export function villageDrift(opts: { hour?: number; speed?: number; radius?: number } = {}) {
  let stopped = false;
  let off: (() => void) | null = null;
  void (async () => {
    const engine = getEngine();
    engine.renderingEnabled = true;
    engine.timeScale = 1;
    const { createWorld } = await import('../world/World');
    const world = await createWorld();
    if (stopped) return;
    engine.setView(world.scene, world.camera);
    world.setAmbientVillagers(true);
    world.setTimeOfDay(opts.hour ?? 7.2, 0);
    world.setCorruption(0);
    world.setCanyonStars(0);
    world.setDust(0);
    world.motherTree.reset();
    world.camera.fov = 50;
    world.camera.updateProjectionMatrix();
    engine.post.setGrade('dawn');
    engine.post.setStress(0);
    engine.post.setSilver(0);
    engine.post.setDOF(160, 120, 0);
    engine.post.fadeTo(0, 0x000000, 1.2);
    const cam = world.camera;
    const t0 = engine.time;
    const r = opts.radius ?? 95;
    const sp = opts.speed ?? 0.014;
    off = engine.onUpdate((_dt, t) => {
      const a = (t - t0) * sp + 3.4;
      cam.position.set(-20 + Math.cos(a) * r, 34 + Math.sin((t - t0) * 0.06) * 6, 12 + Math.sin(a) * r);
      cam.lookAt(-14, 22, 10);
    }, 10);
  })();
  return () => {
    stopped = true;
    off?.();
    off = null;
  };
}
