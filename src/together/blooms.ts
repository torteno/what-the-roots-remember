// Lantern colours a student picks when joining (the three blooms of the village). No heavy imports.
export type Bloom = 'violet' | 'red' | 'blue';
export const BLOOM_IDS: Bloom[] = ['violet', 'red', 'blue'];

export const BLOOM_INFO: Record<Bloom, { name: string; css: string; hex: number; line: string }> = {
  violet: { name: 'Violet', css: '#b79cff', hex: 0xb79cff, line: 'steadies a failing heart' },
  red: { name: 'Red', css: '#ff7a6b', hex: 0xff7a6b, line: 'strengthens a builder’s arms' },
  blue: { name: 'Blue', css: '#6fb6ff', hex: 0x6fb6ff, line: 'closes a wound' },
};

export const isBloom = (b: unknown): b is Bloom => b === 'violet' || b === 'red' || b === 'blue';
