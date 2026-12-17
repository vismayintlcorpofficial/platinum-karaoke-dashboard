// Sends a small sample catalogue, a few users and random plays to the API,
// so you can check an installation end to end.
//
// Usage:
//   node scripts/send-test-data.mjs --url http://localhost:3000 --key <api-key> [--plays 200] [--days 30]
//
// Environment variables API_URL and API_KEY work too. In development the
// server accepts the key "dev-ingest-key-change-me" when INGEST_API_KEYS is unset.
// Safe to run more than once: every play carries an id, so a second run with
// the same --seed adds nothing new.

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const baseUrl = String(arg("url", process.env.API_URL || "http://localhost:3000")).replace(/\/+$/, "");
const apiKey = arg("key", process.env.API_KEY || "dev-ingest-key-change-me");
const playCount = Math.max(1, Number(arg("plays", 200)) || 200);
const days = Math.max(1, Number(arg("days", 30)) || 30);
const seed = Number(arg("seed", 1)) || 1;

const SONGS = [
  { songNumber: "1004", title: "My Way", artist: "Frank Sinatra", type: "MIDI" },
  { songNumber: "1050", title: "Bohemian Rhapsody", artist: "Queen", type: "MIDI" },
  { songNumber: "5001", title: "Bohemian Rhapsody", artist: "Queen", type: "Chorus" },
  { songNumber: "1101", title: "Hotel California", artist: "Eagles", type: "MIDI" },
  { songNumber: "1188", title: "Dancing Queen", artist: "ABBA", type: "Train" },
  { songNumber: "1230", title: "I Will Always Love You", artist: "Whitney Houston", type: "RS" },
  { songNumber: "1277", title: "Don't Stop Believin'", artist: "Journey", type: "MIDI" },
  { songNumber: "1358", title: "Set Fire to the Rain", artist: "Adele", type: "MIDI" },
  { songNumber: "1402", title: "Livin' on a Prayer", artist: "Bon Jovi", type: "PRS" },
  { songNumber: "1499", title: "Tiny Dancer", artist: "Elton John", type: "Train" },
  { songNumber: "1610", title: "Perfect", artist: "Ed Sheeran", type: "MIDI" },
  { songNumber: "1825", title: "Without You", artist: "Mariah Carey", type: "PRS" },
];
const USERS = [
  { id: "USER-00001", name: "John Smith" },
  { id: "USER-00002", name: "Michael Cruz" },
  { id: "USER-00003", name: "Sarah Johnson" },
  { id: "USER-00004", name: "Emily Davis" },
  { id: "USER-00005", name: "Daniel Santos" },
  { id: "USER-00006", name: "Grace Clark" },
];
const ROOMS = ["Room 1", "Room 2", "Room 3", "VIP"];

// Small deterministic random generator, so --seed repeats the same plays
let state = seed >>> 0;
function rand() {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = list => list[Math.floor(rand() * list.length)];

async function call(method, path, body) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data;
  try {
    data = await res.json();
  } catch {
    data = { error: { code: "not_json", message: `HTTP ${res.status} without a JSON body` } };
  }
  if (!res.ok) {
    throw new Error(`${method} ${path} -> HTTP ${res.status}: ${data.error?.code ?? ""} ${data.error?.message ?? ""}`);
  }
  return data;
}

// Midnight today (this computer's time); plays fall on the days before it,
// so they never depend on the time of day the script runs.
const today = new Date();
today.setHours(0, 0, 0, 0);

try {
  const health = await call("GET", "/api/v1/health");
  console.log(`Server reachable, API version ${health.version}`);

  const songs = await call("POST", "/api/v1/songs", { songs: SONGS });
  console.log(`Songs:  ${songs.created} created, ${songs.updated} updated, ${songs.unchanged} unchanged`);

  const users = await call("POST", "/api/v1/users", { users: USERS });
  console.log(`Users:  ${users.created} created, ${users.updated} updated, ${users.unchanged} unchanged`);

  const plays = [];
  for (let i = 0; i < playCount; i++) {
    const dayOffset = 1 + Math.floor(rand() * days);
    const secondOfEvening = Math.floor(rand() * 6 * 3600); // 18:00 to 23:59
    const playedAt = new Date(today.getTime() - dayOffset * 86400000 + 18 * 3600000 + secondOfEvening * 1000);
    const room = pick(ROOMS);
    plays.push({
      id: `test-${seed}-${i}`,
      songNumber: pick(SONGS).songNumber,
      userId: pick(USERS).id,
      playedAt: playedAt.toISOString(),
      room,
      deviceId: `${room.toLowerCase().replace(/\s+/g, "-")}-pc`,
    });
  }
  let accepted = 0;
  let duplicates = 0;
  let rejected = 0;
  for (let i = 0; i < plays.length; i += 500) {
    const result = await call("POST", "/api/v1/plays", { plays: plays.slice(i, i + 500) });
    accepted += result.accepted;
    duplicates += result.duplicates;
    rejected += result.rejected.length;
  }
  console.log(`Plays:  ${accepted} accepted, ${duplicates} duplicates, ${rejected} rejected`);

  // One log the way the Android app sends it (its own path, header and field names)
  const logRes = await fetch(`${baseUrl}/metrics/play-log`, {
    method: "POST",
    headers: { "x-device-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      user_id: "GUEST",
      played_at: new Date(today.getTime() - 86400000 + 20 * 3600000 + seed * 1000).toISOString(),
      song_number: "1610",
      song_title: "Perfect",
      artist: "Ed Sheeran",
      play_count: 1,
      device_id: "DEV-KARAOKE-001",
    }),
  });
  const log = await logRes.json().catch(() => ({}));
  if (!logRes.ok || !log.success) {
    throw new Error(`POST /metrics/play-log -> HTTP ${logRes.status}: ${log.error_code ?? ""} ${log.message ?? ""}`);
  }
  console.log(`Play log: HTTP ${logRes.status} (${logRes.status === 201 ? "new" : "already received"}), ${log.log_id}`);

  const stats = await call("GET", "/api/v1/stats");
  console.log(`Server now holds ${stats.plays} plays, ${stats.songs} songs, ${stats.users} users.`);
  console.log("Open the dashboard and press the refresh button in the header to see them.");
} catch (err) {
  console.error(`Failed: ${err.message}`);
  if (err.cause?.code === "ECONNREFUSED") console.error(`Is the server running at ${baseUrl}?`);
  process.exit(1);
}
