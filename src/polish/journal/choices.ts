// The story's choice points, in story order, written for the Journal's "Your Choices" page.
// Ids and values are the ones the chapters record with recordChoice() (src/story/chapters/*.ts).
// If the story adds or renames a choice, add or rename it here; an unknown value is simply skipped.

export type Lean = -2 | -1 | 0 | 1 | 2; // negative = held back, positive = took more

export interface ChoiceOption {
  value: string;
  label: string;
  /** what this says about holding back (-) vs taking more (+); drives the balance meter */
  lean?: Lean;
}

export interface ChoicePoint {
  id: string;
  chapter: string;
  title: string;
  /** the situation, in the narrator's past tense */
  context: string;
  options?: ChoiceOption[];
  /** results (minigames) instead of a pick from options: return the sentence to show, or null */
  result?: (value: string, all: Record<string, string>) => string | null;
  /** this one decided the ending */
  decisive?: boolean;
  /** shows "The roots will remember that." when made */
  memorable?: boolean;
}

export const CHOICE_POINTS: ChoicePoint[] = [
  {
    id: 'ration',
    chapter: 'ch1',
    title: 'Half a petal each',
    context: 'The violets were almost gone. Sefa held out your share. The weaver’s boy hadn’t had any for a week.',
    options: [
      { value: 'took', label: 'You took your ration.', lean: 1 },
      { value: 'left', label: 'You left it for the weaver’s boy.', lean: -1 },
    ],
    memorable: true,
  },
  {
    id: 'ch1_elder',
    chapter: 'ch1',
    title: 'Sealed for a reason',
    context: 'The Elder warned you about the eastern caves.',
    options: [
      { value: 'asked', label: 'You asked him what the reason was.' },
      { value: 'knew', label: 'You told him you already knew.' },
      { value: 'silent', label: 'You said nothing.' },
    ],
    memorable: true,
  },
  {
    id: 'shattered',
    chapter: 'ch2',
    title: 'The glowing veins',
    context: 'Deep in the sealed caves, you chipped tungsten from the walls.',
    result: (v, all) => {
      const broke = Number(v) || 0;
      const got = Number(all.fragments ?? 3);
      const frag = `${got} fragment${got === 1 ? '' : 's'}`;
      return broke === 0 ? `You carried out ${frag} without shattering a single one.` : `You carried out ${frag}, and shattered ${broke} along the way.`;
    },
  },
  {
    id: 'dose',
    chapter: 'ch3',
    title: 'How much silver',
    context: 'You ground the fragments into dust and mixed them into the soil.',
    result: (v) => {
      const d = Number(v);
      if (!Number.isFinite(d)) return null;
      if (d <= 0.2) return 'You used the smallest dose you could.';
      if (d >= 0.9) return 'You used as much as the soil would take.';
      if (d >= 0.6) return 'You used a heavy hand.';
      return 'You used a moderate dose.';
    },
  },
  {
    id: 'fest_toast',
    chapter: 'ch3',
    title: 'Raise your cup',
    context: 'At the Silver Festival, the Steward asked you to choose the words for the toast.',
    options: [
      { value: 'silver', label: '“To silver, and no more waiting!”', lean: 1 },
      { value: 'tree', label: '“To the Mother Tree.”' },
      { value: 'caution', label: '“To being careful what we ask of it.” They laughed.', lean: -1 },
      { value: 'silent', label: 'You raised the cup and said nothing. They cheered anyway.' },
    ],
  },
  {
    id: 'fest_tug',
    chapter: 'ch3',
    title: 'A pinch before the bout',
    context: 'Before the Tug-of-Vine, the Crier offered you a little silver. Everybody had one, apparently.',
    options: [
      { value: 'silver', label: 'You took the pinch of silver.', lean: 1 },
      { value: 'fair', label: 'You pulled on your own.', lean: -1 },
    ],
  },
  {
    id: 'fest_note',
    chapter: 'ch3',
    title: 'The Gratitude Wall',
    context: 'Everyone at the festival had pinned up something to be grateful for. There was a space for yours.',
    options: [
      { value: 'heart', label: '“Grateful for my heart. For the first time, it is quiet.”' },
      { value: 'old_ways', label: '“Grateful for the old ways. Someone should remember them.”' },
      { value: 'blank', label: 'You pinned up a blank page.' },
    ],
  },
  {
    id: 'fest_elder',
    chapter: 'ch3',
    title: 'At the edge of the light',
    context: 'The Elder stood outside the festival, where the lanterns didn’t reach.',
    options: [
      { value: 'beautiful', label: 'You said it was beautiful.' },
      { value: 'dark', label: 'You asked why the Elder was out there in the dark.' },
      { value: 'stood', label: 'You stood there too, for a while.' },
    ],
  },
  {
    id: 'elder_eat',
    chapter: 'ch3',
    title: '“You haven’t eaten.”',
    context: 'The Elder found you bent over the flower.',
    options: [
      { value: 'finished', label: '“I’ll eat when it’s finished.”', lean: 1 },
      { value: 'not_hungry', label: '“I’m not hungry.”' },
      { value: 'silent', label: 'You kept working in silence.' },
    ],
  },
  {
    id: 'elder_source',
    chapter: 'ch3',
    title: '“Where did you get that?”',
    context: 'He was looking at the silver in the flower.',
    options: [
      { value: 'honest', label: 'You told him the truth: the eastern caves.' },
      { value: 'defiant', label: '“Does it matter? Look at it.”', lean: 1 },
      { value: 'lie', label: 'You lied: it washed down the river.' },
    ],
    memorable: true,
  },
  {
    id: 'elder_heart',
    chapter: 'ch3',
    title: 'Something that grows quickly',
    context: 'The Elder said that just because something grows quickly doesn’t mean it can sustain itself. Your heart was racing.',
    options: [
      { value: 'spoke', label: '“Neither can I.”' },
      { value: 'silent', label: 'You pressed a hand to your chest and said nothing.' },
    ],
    memorable: true,
  },
  {
    id: 'press_flower',
    chapter: 'ch4',
    title: 'Be careful what you ask of it',
    context: 'The silver flower hummed in your hand, over the Mother Tree’s exposed roots.',
    options: [
      { value: 'press', label: 'You pressed the flower into the roots.', lean: 2 },
      { value: 'step_back', label: 'You stepped back.', lean: -2 },
    ],
    decisive: true,
    memorable: true,
  },
  {
    id: 'leap_attempts',
    chapter: 'ch5',
    title: 'The leap',
    context: 'The Mother Tree was falling.',
    result: (v) => {
      const n = Number(v);
      return Number.isFinite(n) && n > 1 ? `You made the leap on attempt ${n}.` : null;
    },
  },
  {
    id: 'worth_it',
    chapter: 'epilogue',
    title: 'Was it worth it?',
    context: 'At the end, the village asked you one question.',
    options: [
      { value: 'yes', label: 'You said yes.' },
      { value: 'no', label: 'You said no.' },
      { value: 'unsure', label: 'You weren’t sure.' },
    ],
  },
];

export const MEMORABLE = new Set(CHOICE_POINTS.filter((c) => c.memorable).map((c) => c.id));

/** -1 (held back) … +1 (took more), or null when no leaning choice has been made yet */
export function balance(all: Record<string, string>): number | null {
  let sum = 0;
  let max = 0;
  for (const c of CHOICE_POINTS) {
    const v = all[c.id];
    if (v === undefined) continue;
    if (c.id === 'dose') {
      const d = Number(v);
      if (Number.isFinite(d)) {
        sum += (d - 0.5) * 2; // -0.8 .. +1
        max += 1;
      }
      continue;
    }
    const o = c.options?.find((x) => x.value === v);
    const weight = Math.max(...(c.options ?? []).map((x) => Math.abs(x.lean ?? 0)));
    if (!o || weight === 0) continue;
    sum += o.lean ?? 0;
    max += weight;
  }
  return max ? Math.max(-1, Math.min(1, sum / max)) : null;
}

/**
 * One question per chapter for the "Your Choices" page, for class discussion. They follow the theme
 * in docs/GDD.md: humanity's inability to restrain itself in the face of innovation.
 */
export const DISCUSS: Record<string, string> = {
  ch1: 'The village rations its violets and honours the Mother Tree. Which details made it feel like a utopia at first, and which made you doubt that?',
  ch2: 'The caves were “sealed for a reason”, but nobody remembers the reason. What does the story suggest about warnings passed down between generations?',
  ch3: '“Just because something grows quickly doesn’t mean it can sustain itself.” What in our own world grows quickly in a way that might not last?',
  ch4: 'When the narrator stood over the roots, whose needs were really being weighed: the village’s, the forest’s, or the narrator’s own heart?',
  ch5: 'For years, the narrator had “stopped halfway”. How does the climb change what the narrator’s weak heart means in the story?',
  epilogue: 'Was it worth it? What would you want to know before deciding whether an innovation is worth what it costs?',
};
