/* ------------------------------------------------------------------ */
/*  DEMO DATA. Only used when DATA_SOURCE=mock (see docs/API.md).      */
/*  Real data arrives through the /api/v1 endpoints and is read from   */
/*  the store (src/lib/store). Server only: the admin layout calls     */
/*  generateMockData() and sends the result to the browser.            */
/* ------------------------------------------------------------------ */
import { addDays } from "./dates";

/* Deterministic PRNG so the demo dataset is stable across renders */
function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ARTIST_NAMES = [
  "Frank Sinatra",
  "Queen",
  "Eagles",
  "Guns N' Roses",
  "Elvis Presley",
  "ABBA",
  "Whitney Houston",
  "Journey",
  "Adele",
  "Bon Jovi",
  "Celine Dion",
  "Michael Jackson",
  "Madonna",
  "Elton John",
  "The Beatles",
  "Bruno Mars",
  "Taylor Swift",
  "Ed Sheeran",
  "Katy Perry",
  "Rihanna",
  "Coldplay",
  "Backstreet Boys",
  "Spice Girls",
  "Mariah Carey",
  "Billy Joel",
  "Harry Nilsson", // only appears in DUPLICATE_SONGS (test data)
];

const USER_NAMES = [
  "John Smith",
  "Michael Cruz",
  "Daniel Santos",
  "James Miller",
  "Robert Garcia",
  "David Wilson",
  "Christopher Lee",
  "Matthew Brown",
  "Andrew Taylor",
  "Joshua Anderson",
  "Kevin Thomas",
  "Brian Martinez",
  "Anthony Robinson",
  "Mark Hernandez",
  "Jason Clark",
  "Ryan Lewis",
  "Steven Walker",
  "Thomas Hall",
  "Eric Young",
  "Jonathan King",
  "Sarah Johnson",
  "Emily Davis",
  "Jessica Rodriguez",
  "Ashley Martinez",
  "Samantha Lopez",
  "Amanda Gonzalez",
  "Jennifer Wilson",
  "Stephanie Moore",
  "Nicole Taylor",
  "Rachel Anderson",
  "Megan Thomas",
  "Lauren Jackson",
  "Hannah White",
  "Elizabeth Harris",
  "Victoria Martin",
  "Sofia Thompson",
  "Chloe Garcia",
  "Natalie Robinson",
  "Grace Clark",
  "Olivia Lewis",
  "Isabella Walker",
  "Mia Hall",
  "Ava Young",
  "Emma King",
  "Sophia Wright",
  "Daniela Scott",
  "Maria Green",
  "Christine Baker",
  "Angela Adams",
];

const SONG_TYPES = ["MIDI", "Train", "Chorus", "RS", "PRS"];

const TITLE_BANK = {
  "Frank Sinatra": [
    "My Way",
    "Fly Me to the Moon",
    "New York, New York",
    "Strangers in the Night",
  ],
  Queen: [
    "Bohemian Rhapsody",
    "Don't Stop Me Now",
    "Somebody to Love",
    "We Are the Champions",
  ],
  Eagles: ["Hotel California", "Take It Easy", "Desperado"],
  "Guns N' Roses": ["Sweet Child O' Mine", "November Rain", "Paradise City"],
  "Elvis Presley": [
    "Can't Help Falling in Love",
    "Suspicious Minds",
    "Jailhouse Rock",
  ],
  ABBA: ["Dancing Queen", "Mamma Mia", "Waterloo", "SOS"],
  "Whitney Houston": [
    "I Will Always Love You",
    "I Wanna Dance with Somebody",
    "Greatest Love of All",
  ],
  Journey: ["Don't Stop Believin'", "Faithfully", "Open Arms"],
  Adele: ["Rolling in the Deep", "Someone Like You", "Set Fire to the Rain"],
  "Bon Jovi": ["Livin' on a Prayer", "It's My Life", "Wanted Dead or Alive"],
  "Celine Dion": ["My Heart Will Go On", "Because You Loved Me"],
  "Michael Jackson": ["Billie Jean", "Man in the Mirror", "Beat It"],
  Madonna: ["Like a Prayer", "Vogue", "Material Girl"],
  "Elton John": ["Rocket Man", "Tiny Dancer", "Your Song"],
  "The Beatles": ["Hey Jude", "Let It Be", "Yesterday"],
  "Bruno Mars": ["Just the Way You Are", "Uptown Funk", "When I Was Your Man"],
  "Taylor Swift": ["Love Story", "Shake It Off", "Blank Space"],
  "Ed Sheeran": ["Perfect", "Shape of You", "Thinking Out Loud"],
  "Katy Perry": ["Firework", "Roar", "Teenage Dream"],
  Rihanna: ["Umbrella", "Diamonds", "Stay"],
  Coldplay: ["Yellow", "Fix You", "The Scientist"],
  "Backstreet Boys": ["I Want It That Way", "Everybody (Backstreet's Back)"],
  "Spice Girls": ["Wannabe", "Spice Up Your Life"],
  "Mariah Carey": ["Hero", "All I Want for Christmas Is You", "Without You"],
  "Billy Joel": ["Piano Man", "Uptown Girl", "We Didn't Start the Fire"],
};

/* ------------------------------------------------------------------ */
/*  TEST DATA: the same song stored under more than one song number,   */
/*  to check the grouping on the Songs page. Fixed numbers (5001+).    */
/* ------------------------------------------------------------------ */
const DUPLICATE_SONGS = [
  // 1. Exact duplicates -> should merge automatically
  {
    songNumber: "5001",
    title: "Bohemian Rhapsody",
    artist: "Queen",
    type: "Chorus",
  },
  {
    songNumber: "5002",
    title: "Bohemian Rhapsody",
    artist: "Queen",
    type: "PRS",
  }, // 3 numbers in one row
  {
    songNumber: "5003",
    title: "My Heart Will Go On",
    artist: "Celine Dion",
    type: "RS",
  },
  {
    songNumber: "5004",
    title: "Hotel California",
    artist: "Eagles",
    type: "Train",
  },

  // 2. Only case / spacing differs -> should merge automatically
  {
    songNumber: "5005",
    title: "MY WAY",
    artist: "Frank Sinatra",
    type: "Chorus",
  },
  {
    songNumber: "5006",
    title: "  Billie   Jean ",
    artist: "Michael Jackson",
    type: "PRS",
  },
  { songNumber: "5007", title: "dancing queen", artist: "ABBA", type: "RS" },

  // 3. Spelling differs -> stays separate until grouped on the Settings
  //    page, which suggests these as "Similar title"
  {
    songNumber: "5008",
    title: "Don't Stop Believing",
    artist: "Journey",
    type: "Train",
  },
  {
    songNumber: "5009",
    title: "Sweet Child of Mine",
    artist: "Guns N' Roses",
    type: "Chorus",
  },
  {
    songNumber: "5010",
    title: "Livin' On A Prayer (Karaoke Version)",
    artist: "Bon Jovi",
    type: "PRS",
  },

  // 4. Same title, different artist -> stays separate until grouped on
  //    the Settings page ("Same title, different artist": here a cover)
  {
    songNumber: "5011",
    title: "Without You",
    artist: "Harry Nilsson",
    type: "MIDI",
  },
];

/* ------------------------------------------------------------------ */
/*  TEST DATA for the Settings page: titles that differ only by an     */
/*  apostrophe, a space or other punctuation. Not grouped              */
/*  automatically; suggested as "Spelling difference". Kept in their   */
/*  own list (and PRNG) so the numbers of the songs above don't move.  */
/* ------------------------------------------------------------------ */
const SPELLING_SONGS = [
  { songNumber: "5012", title: "Dont Stop Me Now", artist: "Queen", type: "RS" },
  { songNumber: "5013", title: "Rocketman", artist: "Elton John", type: "Chorus" },
  { songNumber: "5014", title: "Its My Life", artist: "Bon Jovi", type: "PRS" },
  { songNumber: "5015", title: "Sweet Child O Mine", artist: "Guns N Roses", type: "Train" },
];

// Builds ~5 months of history ending on `now`. Same output as the old
// hard-coded dataset (same seeds, same order of random draws).
function buildMockData(now) {
  const rand = mulberry32(88771);
  const randInt = (min, max) => Math.floor(rand() * (max - min + 1)) + min;

  const users = USER_NAMES.map((name, i) => ({
    id: `USER-${String(i + 1).padStart(5, "0")}`,
    name,
  }));

  let songNumber = 1000;
  const catalogue = [];
  ARTIST_NAMES.forEach(artist => {
    (TITLE_BANK[artist] || []).forEach(title => {
      songNumber += randInt(4, 20);
      catalogue.push({ songNumber: String(songNumber), title, artist });
    });
  });
  // Track type per song from its own PRNG (doesn't disturb `rand`)
  const typeRand = mulberry32(5150);
  catalogue.forEach(song => {
    song.type =
      typeRand() < 0.6
        ? "MIDI"
        : SONG_TYPES[1 + Math.floor(typeRand() * (SONG_TYPES.length - 1))];
  });

  // Zipf-like popularity weights so some songs dominate
  const shuffled = [...catalogue].sort(() => rand() - 0.5);
  const weightEntries = shuffled.map((s, i) => [s.songNumber, 1 / Math.pow(i + 1, 0.72)]);
  const weightSum = weightEntries.reduce((a, [, w]) => a + w, 0);

  const plays = [];
  let id = 1;
  for (let dayOffset = 150; dayOffset >= 0; dayOffset--) {
    const day = addDays(now, -dayOffset);
    const isWeekend = day.getDay() === 0 || day.getDay() === 6;
    const base = isWeekend ? randInt(28, 46) : randInt(14, 28);
    const seasonalBoost = day.getMonth() === 11 ? 1.4 : 1; // Dec bump
    const playsToday = Math.round(base * seasonalBoost);
    for (let p = 0; p < playsToday; p++) {
      let r = rand() * weightSum;
      let chosen = weightEntries[0][0];
      for (const [number, w] of weightEntries) {
        r -= w;
        if (r <= 0) {
          chosen = number;
          break;
        }
      }
      const hour = isWeekend ? randInt(15, 23) : randInt(11, 22);
      const playedAt = new Date(
        day.getFullYear(), day.getMonth(), day.getDate(),
        hour, randInt(0, 59), randInt(0, 59),
      );
      const user = users[randInt(0, users.length - 1)];
      plays.push({ id: String(id++), userId: user.id, songNumber: chosen, playedAt });
    }
  }

  // Plays for the test duplicates, from a separate PRNG
  const dupRand = mulberry32(424242);
  const dupInt = (min, max) => Math.floor(dupRand() * (max - min + 1)) + min;
  for (let dayOffset = 150; dayOffset >= 0; dayOffset--) {
    const day = addDays(now, -dayOffset);
    DUPLICATE_SONGS.forEach(song => {
      if (dupRand() > 0.2) return;
      const playedAt = new Date(
        day.getFullYear(), day.getMonth(), day.getDate(),
        dupInt(11, 23), dupInt(0, 59), dupInt(0, 59),
      );
      plays.push({
        id: String(id++),
        userId: users[dupInt(0, users.length - 1)].id,
        songNumber: song.songNumber,
        playedAt,
      });
    });
  }

  // Same again for the spelling test songs
  const spellRand = mulberry32(90210);
  const spellInt = (min, max) => Math.floor(spellRand() * (max - min + 1)) + min;
  for (let dayOffset = 150; dayOffset >= 0; dayOffset--) {
    const day = addDays(now, -dayOffset);
    SPELLING_SONGS.forEach(song => {
      if (spellRand() > 0.15) return;
      const playedAt = new Date(
        day.getFullYear(), day.getMonth(), day.getDate(),
        spellInt(11, 23), spellInt(0, 59), spellInt(0, 59),
      );
      plays.push({
        id: String(id++),
        userId: users[spellInt(0, users.length - 1)].id,
        songNumber: song.songNumber,
        playedAt,
      });
    });
  }

  return {
    songs: [
      ...catalogue,
      ...DUPLICATE_SONGS.map(s => ({ ...s })),
      ...SPELLING_SONGS.map(s => ({ ...s })),
    ],
    users,
    plays,
  };
}

// Cached per calendar day so every request doesn't rebuild it.
let cache = { key: null, data: null };
export function generateMockData(now = new Date()) {
  const key = now.toDateString();
  if (cache.key !== key) cache = { key, data: buildMockData(now) };
  return cache.data;
}
