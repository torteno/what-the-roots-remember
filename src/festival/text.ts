// Every word the Silver Festival puts on cloth, wood or the Crier's tongue. All original (no song lyrics).
// The slogans are the Council's propaganda: cheerful on the surface, controlling underneath.

/** banner slogans (index = atlas slot). The first is the stage banner, the last few hang over the road. */
export const BANNERS = [
  'SILVER IS THE FUTURE', // 0 stage
  'THREE WEEKS, NOT THREE MONTHS', // 1
  'NO MORE WAITING', // 2
  'A GRATEFUL HEART IS A STEADY HEART', // 3
  'JOY IS EVERYONE’S DUTY', // 4
  'THE ROOTS REMEMBER WHO GIVES', // 5
  'WHAT THE ELDERS FEARED, WE HARVEST', // 6
  'ONE VILLAGE · ONE BLOOM · ONE FUTURE', // 7
  'DOUBT IS A WEED', // 8
  'SEALED WAS SAFE. OPEN IS PLENTY.', // 9
  'THE FOREST WILL ALWAYS PROVIDE', // 10
  'PROSPERITY FOR ALL WHO TAKE PART', // 11
  'THE OLD WAYS KEPT YOU HUNGRY', // 12
  'YOUR ATTENDANCE HAS BEEN NOTED', // 13
  'WELCOME TO THE SILVER FESTIVAL', // 14 entrance arch
  'GRATITUDE GROWS THE GROVE', // 15 the wall
  'THE COUNCIL PROVIDES', // 16 road arch
  'TONIGHT, NOBODY WAITS', // 17 road arch
] as const;

export const B = {
  stage: 0,
  perimeter: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  ledger: 13,
  entrance: 14,
  wall: 15,
  road: [16, 6, 17],
};

/** carved stall / booth signs (atlas slots) */
export const SIGNS = [
  'SILVER-HONEY CAKES', // 0
  'ROOT-NUTS · ROASTED SLOW', // 1
  'VIOLET CORDIAL · FIZZ', // 2
  'MOSS TEA', // 3
  'DRUM CIRCLE', // 4
  'LANTERN TOSS', // 5
  'TUG-OF-VINE', // 6
  'SIGN THE LEDGER', // 7
  'FREE · BY ORDER OF THE COUNCIL', // 8
  'ALL FAMILIES WELCOME', // 9
] as const;

/** the Crier on the stage, between the music (one every ~40 s while you roam) */
export const ANNOUNCEMENTS = [
  'Reminder from the Council: joy is everyone’s duty tonight!',
  'Gratitude notes may be pinned at the Wall. The Council reads every one!',
  'Families who came tonight will be first in line for silver. Families who stayed home… will be remembered!',
  'Don’t forget to sign the Ledger! Attendance is joy, and joy is noted!',
  'Lost child at the honey-cake stall! Will her mother please celebrate more carefully!',
  'The healers’ ration ledgers are closed! Have a second cordial! Have a third!',
  'Has anyone seen the Elder? No? Good! More cake for the rest of us!',
  'Remember, friends: a festival missed is a gift refused!',
  'Silver is the future! Say it with me! Silver is the future!',
  'The Lantern Release begins when our cultivator lights the first lantern. No rush! Unless you’re tired of joy!',
];

/** the Gratitude Wall: notes pinned by villagers */
export const NOTES = [
  ['Thank you, Council, for the silver. My son’s hands stopped shaking.', 'Weaver Lio'],
  ['Grateful for the new blooms. I can’t remember what my old garden smelled like.', 'no name'],
  ['I am grateful. I am grateful. I am grateful.', 'Mira, age 9'],
  ['Thank you for opening the caves. Grandfather said not to, but he is very old.', 'T.'],
  ['Grateful the ration ledger is closed. Grateful the attendance ledger is open.', 'Healer Oda'],
  ['My roof beam went up in an hour. I didn’t know what to do with the rest of the day.', 'Tamsin'],
  ['Grateful to be grateful.', 'no name'],
  ['Thank you for the festival. Please don’t write my name in the other book.', 'scratched out'],
] as const;

/** what the player can pin up */
export const MY_NOTES = [
  { text: 'Grateful for my heart. For the first time, it is quiet.', id: 'heart' },
  { text: 'Grateful for the old ways. Someone should remember them.', id: 'old_ways' },
  { text: '(Leave the paper blank.)', id: 'blank' },
] as const;

export type FoodId = 'cake' | 'nuts' | 'cordial' | 'fizz' | 'tea';

export interface FoodInfo {
  id: FoodId;
  name: string;
  /** what the vendor says handing it over */
  offer: string;
  /** narration after each bite/sip (last one is the finish) */
  bites: string[];
  /** bite or sip */
  verb: 'bite' | 'sip';
}

export const FOODS: Record<FoodId, FoodInfo> = {
  cake: {
    id: 'cake',
    name: 'Silver-honey cake',
    verb: 'bite',
    offer: 'Silver-honey cake! The bees went wild for the new blooms. Three hives full in a week!',
    bites: ['Sweet. Then sweeter.', 'The glitter crunched like frost between my teeth.', 'Underneath the honey, a taste like a coin held on the tongue.'],
  },
  nuts: {
    id: 'nuts',
    name: 'Ember-roasted root-nuts',
    verb: 'bite',
    offer: 'Roasted the old way, in the coals. Takes an hour. Nobody waits an hour any more, but here we are.',
    bites: ['Hot enough to juggle.', 'Smoky. Bitter at the edges.', 'They tasted like every autumn I could remember.'],
  },
  cordial: {
    id: 'cordial',
    name: 'Violet cordial',
    verb: 'sip',
    offer: 'Violet cordial. A whole cup. No ledger, no half petals. Drink it all.',
    bites: ['Cool, and floral, and heavy.', 'My heartbeat slowed until I could barely feel it.', 'Last month this cup would have been a family’s ration for a season.'],
  },
  fizz: {
    id: 'fizz',
    name: 'Silverberry fizz',
    verb: 'sip',
    offer: 'Silverberry fizz! It sparkles going down. Everyone says so!',
    bites: ['It hissed and sparkled.', 'The lanterns smeared into long silver threads.', 'For a moment the whole grove shimmered like it wasn’t quite there.'],
  },
  tea: {
    id: 'tea',
    name: 'Moss tea',
    verb: 'sip',
    offer: 'Moss tea. Nobody drinks it any more. They say silver tastes sweeter.',
    bites: ['Warm. Earthy. Faintly blue.', 'It tasted like rain on the Mother Tree’s bark.', 'The moss at my feet seemed to glow a little brighter.'],
  },
};

/** the ride: lines over the carriage journey (who, text, at fraction of the road) */
export const RIDE_LINES: [string, string, number][] = [
  ['The Crier', 'Make way! Make way for the cultivator!', 0.03],
  ['Tamsin', 'Light as a seed! We could pull this to the canyon and back!', 0.14],
  ['', 'They had strung lanterns along the whole of the old trail. I had never seen so much light in the forest.', 0.26],
  ['A child', 'Cultivator! Is it true you can grow anything now?', 0.4],
  ['The Crier', 'What the elders feared, we harvest! Say it louder!', 0.52],
  ['', 'Between the lanterns, the moss on the roots had gone dim. Nobody looked down. I didn’t either.', 0.64],
  ['The Crier', 'Silver is the future! Three weeks, not three months!', 0.8],
];
