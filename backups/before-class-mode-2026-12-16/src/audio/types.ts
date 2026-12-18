// AUDIO API CONTRACT. Implemented by src/audio/index.ts (export const audio: AudioSystem).
import type * as THREE from 'three';

export type SfxName =
  // UI
  | 'ui_hover' | 'ui_click' | 'ui_confirm' | 'ui_back' | 'ui_error' | 'page_turn' | 'codex_unlock' | 'achievement' | 'choice_select'
  // flowers & cultivation
  | 'pickup_flower' | 'harvest' | 'harvest_perfect' | 'bloom' | 'bloom_burst' | 'wilt' | 'soil_dig' | 'water_pour' | 'grind'
  // tungsten & tech
  | 'tungsten_chip' | 'tungsten_infuse' | 'metal_ring' | 'root_connect' | 'root_spark' | 'electric_hum' | 'puzzle_complete' | 'shimmer' | 'glitch'
  // movement
  | 'footstep_wood' | 'footstep_dirt' | 'footstep_stone' | 'footstep_moss' | 'jump' | 'land' | 'land_hard' | 'grab' | 'whoosh'
  // body
  | 'heartbeat' | 'gasp' | 'breath_relief'
  // world
  | 'creak' | 'crack_big' | 'tree_groan' | 'tree_fall_impact' | 'debris' | 'rumble' | 'wind_gust' | 'bird_chirp' | 'water_drip'
  | 'fire_crackle' | 'door_stone' | 'leaves_rustle' | 'crowd_gasp' | 'crowd_cheer' | 'child_laugh'
  // multiplayer / meta
  | 'vote_cast' | 'join_chime' | 'countdown_tick' | 'round_start' | 'round_end' | 'leaderboard_up' | 'alert' | 'sparkle' | 'title_hit';

export type AmbienceProfile =
  | 'silence' | 'forest_dawn' | 'forest_day' | 'forest_dusk' | 'forest_night' | 'village' | 'canyon' | 'cave' | 'corrupted' | 'ruin';

export interface MusicHandle {
  readonly currentTime: number; // seconds into the track (accurate, AudioContext-based)
  readonly duration: number;
  readonly playing: boolean;
  fadeTo(volume: number, seconds: number): void;
  stop(fadeSeconds?: number): void;
  /** schedule a callback at a track time (seconds). Fires once. */
  at(time: number, fn: () => void): void;
  onEnded(fn: () => void): void;
}

export interface SfxOptions {
  volume?: number; // 0..1 (default 1)
  pitch?: number; // playback rate multiplier (default 1, small random variation applied automatically unless exact=true)
  pan?: number; // -1..1
  position?: THREE.Vector3; // 3D positional (requires setListener)
  exact?: boolean;
  delay?: number; // seconds
}

export interface AdaptiveScoreState {
  /** 0..1 overall intensity (exploration 0.2, tension 0.6, action 1) */
  intensity: number;
  /** 0..1 tungsten corruption: warm organic instruments → cold metallic / detuned */
  corruption: number;
  mood: 'peaceful' | 'wonder' | 'tense' | 'eerie' | 'triumph' | 'collapse' | 'grief' | 'hope';
}

export interface AudioSystem {
  /** must be called from a user gesture (click/keypress) before any sound */
  unlock(): Promise<void>;
  readonly unlocked: boolean;
  readonly ctx: AudioContext | null;

  // --- licensed / recorded music tracks (mp3 in /public/audio)
  playMusic(url: string, opts?: { volume?: number; fadeIn?: number; loop?: boolean; startAt?: number }): Promise<MusicHandle>;
  /** preload a track so playMusic starts instantly */
  preload(url: string): Promise<void>;
  stopMusic(fadeSeconds?: number): void;

  // --- procedural SFX
  sfx(name: SfxName, opts?: SfxOptions): void;

  // --- ambience beds (crossfaded, procedural)
  setAmbience(profile: AmbienceProfile, crossfadeSeconds?: number): void;

  // --- original adaptive score (procedural, plays under gameplay)
  setScore(state: Partial<AdaptiveScoreState> | null, crossfadeSeconds?: number): void; // null = stop score

  // --- heartbeat layer for the protagonist's heart condition
  setHeartbeat(bpm: number, volume: number): void;

  /** duck music/ambience under dialogue or important SFX (0..1 amount) */
  duck(amount: number, seconds?: number): void;

  setVolumes(v: { master?: number; music?: number; sfx?: number }): void;
  /** for positional audio */
  setListener(camera: THREE.Camera | null): void;
}
