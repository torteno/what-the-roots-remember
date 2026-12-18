// RINGS: the game's achievements. A tree records every year in a ring; these record what you did.
// Ids are stable (stored in localStorage). Order = drawing order from the heartwood outward.

export type RingGroup = 'Story' | 'Choices' | 'Discovery' | 'Together';
export type RingTone = 'amber' | 'moss' | 'silver' | 'violet' | 'blue' | 'red';

export interface RingDef {
  id: string;
  title: string;
  desc: string;
  group: RingGroup;
  tone: RingTone;
  /** hidden until earned (spoilers) */
  secret?: boolean;
}

export const RINGS: RingDef[] = [
  // ---- the heartwood: the story itself
  { id: 'first_light', title: 'The Morning Light', desc: 'Wake in the Home Tree before the sun.', group: 'Story', tone: 'moss' },
  { id: 'sealed', title: 'Sealed for a Reason', desc: 'Go down to the sealed eastern caves.', group: 'Story', tone: 'amber' },
  { id: 'three_weeks', title: 'Three Weeks', desc: 'Grow a flower with tungsten.', group: 'Story', tone: 'silver' },
  { id: 'careful', title: 'Be Careful What You Ask', desc: 'Reach the exposed roots of the Mother Tree.', group: 'Story', tone: 'silver' },
  { id: 'now_i_ran', title: 'Now I Ran', desc: 'Climb to the highest platform without stopping halfway.', group: 'Story', tone: 'amber', secret: true },
  { id: 'remember', title: 'What the Roots Remember', desc: 'See the story through to the end of the Mother Tree.', group: 'Story', tone: 'silver', secret: true },
  { id: 'slowly', title: 'Some Things Grow Slowly', desc: 'Step back from the roots.', group: 'Story', tone: 'moss', secret: true },
  { id: 'both_roads', title: 'Both Roads', desc: 'See both endings.', group: 'Story', tone: 'amber', secret: true },

  // ---- the choices you made
  { id: 'half_petal', title: 'Half a Petal', desc: 'Leave your violet ration for someone who needs it more.', group: 'Choices', tone: 'violet' },
  { id: 'honest', title: 'The Eastern Caves', desc: 'Tell the Elder the truth about where the tungsten came from.', group: 'Choices', tone: 'amber' },
  { id: 'neither', title: 'Neither Can I', desc: 'Tell the Elder what your heart has cost you.', group: 'Choices', tone: 'violet' },
  { id: 'steady_hands', title: 'Steady Hands', desc: 'Chip the tungsten veins without shattering a single fragment.', group: 'Choices', tone: 'silver' },
  { id: 'light_hand', title: 'A Light Hand', desc: 'Cultivate with the smallest dose of tungsten.', group: 'Choices', tone: 'moss' },
  { id: 'silver_future', title: 'Silver Is the Future', desc: 'Cultivate with the largest dose of tungsten.', group: 'Choices', tone: 'silver' },
  { id: 'first_leap', title: 'Never Looked Down', desc: 'Make the leap on the first try.', group: 'Choices', tone: 'amber', secret: true },
  { id: 'worth_it', title: 'Was It Worth It?', desc: 'Answer the question at the end of the story.', group: 'Choices', tone: 'blue' },

  // ---- what you discovered
  { id: 'first_codex', title: 'Every Hand', desc: 'Discover your first Codex entry.', group: 'Discovery', tone: 'moss' },
  { id: 'traits', title: 'Signs of the Cage', desc: 'Discover every dystopian trait in the Codex.', group: 'Discovery', tone: 'silver' },
  { id: 'archivist', title: 'The Roots Remember Everything', desc: 'Discover the whole Codex.', group: 'Discovery', tone: 'amber' },
  { id: 'episode', title: 'Stopped Halfway', desc: 'Live through a heart episode.', group: 'Discovery', tone: 'red' },
  { id: 'many_hands', title: 'Many Hands', desc: 'Give silver blooms to three villagers.', group: 'Discovery', tone: 'silver' },
  { id: 'patience', title: 'The Long Patience', desc: 'Hold back three times.', group: 'Discovery', tone: 'moss' },
  { id: 'shutter', title: 'Pressed Between Pages', desc: 'Save a photograph in Photo Mode.', group: 'Discovery', tone: 'amber' },

  // ---- the bark: what you did with everyone else
  { id: 'host', title: 'The Whole Grove', desc: 'Host a Class Mode grove.', group: 'Together', tone: 'silver' },
  { id: 'join', title: 'One of Many', desc: 'Join a grove from your own device.', group: 'Together', tone: 'blue' },
  { id: 'solo', title: 'Practice Grove', desc: 'Tend a Solo Grove against the villagers.', group: 'Together', tone: 'moss' },
];

export const RING_BY_ID: Record<string, RingDef> = Object.fromEntries(RINGS.map((r) => [r.id, r]));

export const TONE_COLORS: Record<RingTone, string> = {
  amber: '#f3c477',
  moss: '#7ff0dc',
  silver: '#a5f3fc',
  violet: '#b79cff',
  blue: '#6fb6ff',
  red: '#ff7a6b',
};
