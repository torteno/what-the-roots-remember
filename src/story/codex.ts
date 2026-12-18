// CODEX — unlockable entries (ids are stable; see docs/GDD.md §8). Read by the Codex screen (src/ui/screens/CodexScreen.ts).
// Quotes marked (Owen) come from Owen MacDonald's story; others are lines spoken in the game.
import { audio } from '../audio';
import { bus } from '../core/events';
import { persist, save } from '../core/save';

export type CodexCategory = 'Dystopian Trait' | 'Lore' | 'Character' | 'Theme';

export interface CodexEntry {
  id: string;
  title: string;
  category: CodexCategory;
  /** dystopian characteristic this entry illustrates */
  trait?: string;
  /** 2–4 sentences; paragraphs separated by a blank line */
  body: string;
  quote?: string;
}

export const CODEX: CodexEntry[] = [
  {
    id: 'mother_tree',
    title: 'The Mother Tree',
    category: 'Dystopian Trait',
    trait: 'Figurehead Worship',
    body:
      'At the centre of the village stands the Mother Tree. Its roots run beneath every path and garden, the oldest houses grew around them, and children are taught to leave offerings at its trunk.\n\n' +
      'The village has no king, but it has a figurehead: one living thing that everyone depends on and no one questions. When a whole society leans on a single source of life and meaning, the real question is not whether it can be trusted, but what happens to everyone if it falls.',
    quote: 'Its crown disappeared into the morning haze; its roots ran beneath every path and garden.',
  },
  {
    id: 'roots_remember',
    title: '“It Remembers Every Hand”',
    category: 'Dystopian Trait',
    trait: 'Constant Surveillance',
    body:
      'The elders say the Mother Tree remembers every hand that has ever touched it, so children whisper their thank-yous to its bark, just in case. It is a comforting story and a watchful one: people behave as if something is always keeping a record.\n\n' +
      'Our world has its own version. Every search, message and purchase is remembered by systems we rarely see, and knowing that changes how we act. In Class Mode the projector names everyone who feeds tungsten to the tree: the roots remember, and so does the room.',
    quote: 'The elders said it remembered every hand that had ever touched it. (Owen)',
  },
  {
    id: 'rationing',
    title: 'The Rationing',
    category: 'Dystopian Trait',
    trait: 'Restricted Freedom',
    body:
      'The healers decide who receives the violet, red and blue blooms, and how much. There is never enough, so there are rules: half a petal each, the weakest first. The rules are fair, and they still hurt.\n\n' +
      'Rationing is how a community survives scarcity, but it also teaches people that their lives are managed by someone else. The moment a shortcut appears that would end the waiting, the rules begin to look less like care and more like a cage, which is exactly when they are easiest to break.',
    quote: 'Half a petal won’t steady a heart.',
  },
  {
    id: 'utopia',
    title: 'The Glowing Village',
    category: 'Dystopian Trait',
    trait: 'Illusion of a Utopian World',
    body:
      'Blue moss lights the windowsills, bridges of living branches cross the canyon, and children play beneath trees thousands of years old. From a distance it looks like paradise.\n\n' +
      'Look closer and the beauty rests on blooms that are scarce, slow and rationed. A mother spends her last blue petals on a scraped knee; builders wait a month for the strength to lift a single beam. The utopia is real, but it is fragile, and everyone in it is one shortage away from fear.',
    quote: 'So we wait. We’re good at waiting.',
  },
  {
    id: 'sealed_caves',
    title: 'The Sealed Caves',
    category: 'Dystopian Trait',
    trait: 'Fear of the Outside World',
    body:
      'Beneath the canyon, the eastern caves were sealed generations ago. Nobody alive remembers exactly why, only that they must stay closed. Fear is handed down like an heirloom, and curiosity is treated as a danger.\n\n' +
      'Dystopias often keep people in by making the outside unthinkable. The narrator’s question is a fair one: is a rule still wise if nobody remembers its reason? The story’s answer is uncomfortable. Sometimes the reason was real all along.',
    quote: 'Those tunnels were sealed for a reason. (Owen)',
  },
  {
    id: 'warning',
    title: 'The Warning Carvings',
    category: 'Dystopian Trait',
    trait: 'Generational Divide',
    body:
      'Carved into the sealed door is a great tree falling, with silver lines running through its roots like veins. The ancestors could not explain tungsten to their great-grandchildren, so they left a picture and hoped it would be enough.\n\n' +
      'Every generation inherits warnings from the last, about technology, the environment and power, and every generation has to decide whether those warnings are wisdom or just fear. The young cultivator decides the old world was simply too afraid. The elders remember why the carvings were made.',
    quote: 'And perhaps there’s a reason for that, too. (Owen)',
  },
  {
    id: 'propaganda',
    title: '“Silver Is the Future”',
    category: 'Dystopian Trait',
    trait: 'Propaganda',
    body:
      'Once the silver blooms arrive, a crier walks the village shouting slogans: Silver is the future! Three weeks, not three months! Nobody mentions the moss going dark, the leaves falling early, or the birds that have stopped singing.\n\n' +
      'Propaganda doesn’t have to lie. It only has to choose what to celebrate and what to ignore. Our world is full of the same voices, announcing every new technology as progress and every cost as somebody else’s problem.',
    quote: 'Silver is the future!',
  },
  {
    id: 'blooms',
    title: 'The Three Blooms',
    category: 'Lore',
    body:
      'Violet steadies a failing heart. Red strengthens a builder’s arms. Blue closes wounds. Here, flowers are medicine and machinery at once: a civilisation that advanced by understanding biology rather than ore and electricity.\n\n' +
      'But every bloom takes months to grow, so every bloom is precious. A world built on slow things learns patience. It also learns hunger.',
    quote: 'Violet for the heart, red for the arms, blue for the wounds.',
  },
  {
    id: 'tungsten',
    title: 'Tungsten',
    category: 'Lore',
    body:
      'Kings Canyon really does hold veins of tungsten, a dense grey metal, along with sulphur compounds in its caves. In the story, a little tungsten dust in the soil makes a flower grow in weeks instead of months, stronger and brighter and threaded with silver.\n\n' +
      'It is the perfect temptation. It works immediately and spectacularly, while its costs are slow, invisible and shared by everyone. Tungsten is the story’s Pandora’s box: once it is open, nobody wants to grow things the old way again.',
    quote: 'One petal settled my heartbeat for nearly a day.',
  },
  {
    id: 'canyon_stars',
    title: 'The Canyon’s Stars',
    category: 'Lore',
    body:
      'When the tungsten flower is pressed into the Mother Tree’s roots, silver vines race to the canyon walls and bloom in the dark. It is the most beautiful thing the village has ever seen.\n\n' +
      'It is also the moment of greatest danger. Innovation is often most dazzling just before its costs come due, and wonder makes a warning very hard to hear.',
    quote: '…as though the canyon had grown its own stars. (Owen)',
  },
  {
    id: 'blue_seed',
    title: 'The Blue Seed',
    category: 'Lore',
    body:
      'After the fall, the Elder presses a small, worn blue seed into a crack between two roots and walks away. The soil around it begins to glow, faintly blue.\n\n' +
      'The seed is slow. It will take months, maybe years. It is everything tungsten is not: patient, small and uncertain. Whether it is enough is a question the story leaves with you.',
    quote: 'Some things grow slowly.',
  },
  {
    id: 'heart',
    title: 'The Narrator’s Heart',
    category: 'Character',
    body:
      'The violet flowers help, but never for long, and the healers’ rationing means there is never enough. Sprinting, climbing and fear all send the narrator’s heart racing toward collapse.\n\n' +
      'The heart is why the narrator reaches for tungsten. Not greed, but need. That is what makes the story’s question so hard: it is easy to condemn reckless ambition, and much harder to tell someone in pain that they should simply wait.',
    quote: 'My heart had never been particularly strong. Even a short climb could leave it racing painfully against my ribs. (Owen)',
  },
  {
    id: 'elder',
    title: 'The Elder',
    category: 'Character',
    body:
      'An elder who has cared for the narrator since childhood: gentle, patient, wary of the old seals. He carries the village’s memory the way the Mother Tree carries its roots.\n\n' +
      'He never forbids anything. He warns, and then lets the young decide. The story asks whether his caution is wisdom or fear, and whether the young are right to stop listening to people who have watched more of the world than they have.',
    quote: 'Just because something grows quickly doesn’t mean it can sustain itself. (Owen)',
  },
  {
    id: 'the_fall',
    title: 'The Fall',
    category: 'Theme',
    body:
      'The Mother Tree splits down its centre and falls across the village. Platforms shatter, roofs collapse, and dust swallows everything. It had been groaning for days, and nobody listened.\n\n' +
      'The warnings were everywhere: the dimming moss, the early leaves, the silent birds, the carvings on the door. Collapse rarely arrives without warning. It arrives after the warnings have been explained away.',
    quote: 'Platforms shattered, roofs collapsed, and dust swallowed the village.',
  },
  {
    id: 'real_world',
    title: 'Real-World Connections',
    category: 'Theme',
    body:
      'Owen named the real issues behind his story: the rise of AI, the internet, Pandora’s box, and the divide between generations.\n\n' +
      'Like tungsten, AI and the internet arrived as miracles that made slow things fast. They genuinely help people with real needs, while their costs to attention, work, trust and the planet are slow, shared and easy to ignore. Older and younger generations see them very differently. And like Pandora’s box, once opened they cannot be closed again, only managed wisely or not.',
  },
  {
    id: 'theme',
    title: 'The Question',
    category: 'Theme',
    body:
      'Humanity struggles to restrain itself in the face of innovation, even when it cannot see the consequences. Should we chase our dreams when those who came before us warned against it?\n\n' +
      'The village ends with brighter flowers and a fallen tree. The narrator ends with a steady heart and a broken home. Was the world left better than it started, or was our idea of success misguided? There is no right answer, only the one you give.',
    quote: 'Was it worth it?',
  },
];

export const CODEX_BY_ID: Record<string, CodexEntry> = Object.fromEntries(CODEX.map((e) => [e.id, e]));

export function isCodexUnlocked(id: string) {
  return save.codex.includes(id);
}

/** Unlock a codex entry (idempotent). Returns true if it was newly unlocked. */
export function unlockCodex(id: string): boolean {
  const entry = CODEX_BY_ID[id];
  if (!entry) {
    console.warn('[codex] unknown id', id);
    return false;
  }
  if (save.codex.includes(id)) return false;
  save.codex.push(id);
  persist();
  try {
    audio.sfx('codex_unlock', { volume: 0.7 });
  } catch {
    /* audio optional */
  }
  bus.emit('codex:unlocked', { id, title: entry.title });
  return true;
}
