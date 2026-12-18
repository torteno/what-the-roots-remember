/** A new (v2) minigame resolves with SWITCH when the player chose "Play the classic version" from its pause menu. */
export const SWITCH: unique symbol = Symbol('minigame:switch-to-classic');
export type Switch = typeof SWITCH;
