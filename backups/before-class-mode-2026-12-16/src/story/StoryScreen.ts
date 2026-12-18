// STORY MODE screen. params:
//   chapter?: number        0-based chapter to start (0..5); default = saved checkpoint (or 0)
//   step?: string           optional step id inside the chapter (testing / checkpoints)
//   fromCinematic?: boolean the opening cinematic just ended → seamless Chapter I hand-off (no fade)
//   camera?: { position:[x,y,z], quaternion:[x,y,z,w], fov }  final cinematic camera pose
//   timeOfDay?: number      time of day at the cinematic's last frame
import * as THREE from 'three';
import './story.css';
import type { Screen } from '../app';
import { getEngine } from '../core/engine';
import { fade } from '../ui/overlay';
import { createWorld } from '../world/World';
import type { CameraPose } from './player/PlayerController';
import { Story } from './runtime';
import { resetStory } from '../core/save';
import { CHAPTERS, resetStoryState, storyState } from './state';

export default class StoryScreen implements Screen {
  private story: Story | null = null;

  async mount(root: HTMLElement, params: Record<string, any> = {}) {
    const engine = getEngine();
    const world = await createWorld();
    // capture the incoming camera (cinematic) before switching views
    let pose: CameraPose | null = null;
    const pc = params.camera;
    if (pc && Array.isArray(pc.position) && Array.isArray(pc.quaternion)) {
      pose = {
        position: new THREE.Vector3().fromArray(pc.position),
        quaternion: new THREE.Quaternion().fromArray(pc.quaternion),
        fov: typeof pc.fov === 'number' ? pc.fov : 50,
      };
    } else if (params.fromCinematic) {
      const c = engine.camera;
      pose = { position: c.position.clone(), quaternion: c.quaternion.clone(), fov: c.fov };
    }
    if (engine.scene !== world.scene || engine.camera !== world.camera) engine.setView(world.scene, world.camera);
    if (pose) {
      world.camera.position.copy(pose.position);
      world.camera.quaternion.copy(pose.quaternion);
      world.camera.fov = pose.fov;
      world.camera.updateProjectionMatrix();
    }
    engine.timeScale = 1;
    engine.post.fadeTo(0);
    if (!params.fromCinematic) fade.set(1);

    // New Story (via the opening cinematic, or explicitly): fresh stats/choices; keeps codex + settings
    if (params.fromCinematic || params.newGame) {
      resetStory();
      resetStoryState();
    }
    const story = new Story(root, world);
    this.story = story;
    (window as any).__story = story;

    let chapter: number;
    if (params.fromCinematic) chapter = 0;
    else if (params.chapter !== undefined && params.chapter !== null && !Number.isNaN(Number(params.chapter))) chapter = Number(params.chapter);
    else chapter = storyState.chapter ?? 0;
    chapter = Math.max(0, Math.min(CHAPTERS.length - 1, Math.floor(chapter)));

    void story.run(chapter, {
      step: typeof params.step === 'string' ? params.step : null,
      fromCinematic: !!params.fromCinematic,
      cameraPose: pose,
      timeOfDay: typeof params.timeOfDay === 'number' ? params.timeOfDay : undefined,
    });
  }

  unmount() {
    const s = this.story;
    this.story = null;
    if (!s) return;
    const keep = s.keepWorldState;
    s.dispose();
    if ((window as any).__story === s) (window as any).__story = null;
    if (!keep) {
      // leave the shared world in a neutral state for the menu vista
      const w = s.world;
      try {
        w.motherTree.reset();
        w.motherTree.setVeins(0);
        w.motherTree.setBloom(0);
        w.motherTree.setDamage(0);
        w.setCorruption(0);
        w.setCanyonStars(0);
        w.setDust(0);
        w.setMossGlow(1);
        w.setAmbientVillagers(true);
        getEngine().post.setSilver(0);
      } catch {
        /* ignore */
      }
    }
  }
}
