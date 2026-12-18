/* ------------------------------------------------------------------ */
/*  File-based data store. SERVER ONLY (uses node:fs).                 */
/*                                                                     */
/*  Layout of DATA_DIR (default: ./data next to package.json):         */
/*    songs.json     catalogue, one object per song number             */
/*    users.json     singers / customers                               */
/*    plays.ndjson   one play per line, append-only                    */
/*    song-groups.json  song groups made on the Settings page          */
/*                                                                     */
/*  Good for one Node server (`npm run build && npm start`, a VPS,     */
/*  Docker with a volume). NOT for serverless hosts such as Vercel,    */
/*  whose disk is read-only and wiped between requests: there, replace */
/*  this file with a database driver that exports the same functions   */
/*  (see src/lib/store/index.js and docs/API.md, "Storage").          */
/* ------------------------------------------------------------------ */
import { promises as fs } from "node:fs";
import path from "node:path";

const SONGS_FILE = "songs.json";
const USERS_FILE = "users.json";
const PLAYS_FILE = "plays.ndjson";
const SONG_GROUPS_FILE = "song-groups.json";

function dataDir() {
  // turbopackIgnore: the folder holds data, not code, so the bundler
  // should not try to trace or include it.
  return path.resolve(
    process.env.DATA_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "data"),
  );
}

// One in-memory copy per server process. Kept on globalThis so `next dev`
// hot reloads don't create a second copy with its own write queue.
function state() {
  if (!globalThis.__platinumStore) {
    globalThis.__platinumStore = {
      dir: null,
      songs: new Map(), // songNumber -> song
      users: new Map(), // id -> user
      plays: [], // in file order (arrival order)
      playIds: new Set(),
      files: {}, // file name -> { mtimeMs, size }
      playsOffset: 0, // bytes of plays.ndjson already read
      queue: Promise.resolve(),
    };
  }
  return globalThis.__platinumStore;
}

// Run fn after every earlier write has finished, so two requests can't
// interleave their writes.
function exclusive(fn) {
  const s = state();
  const run = s.queue.then(fn, fn);
  s.queue = run.catch(() => {});
  return run;
}

async function statOrNull(file) {
  try {
    return await fs.stat(file);
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

async function readJsonArray(file) {
  try {
    const text = await fs.readFile(file, "utf8");
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw new Error(`Could not read ${file}: ${err.message}`);
  }
}

// Write to a temp file first, then rename, so a crash never leaves half a file.
async function writeJsonAtomic(file, value) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value, null, 1));
  await fs.rename(tmp, file);
}

function addPlayLines(s, text) {
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const play = JSON.parse(line);
      if (play && play.id && !s.playIds.has(play.id)) {
        s.playIds.add(play.id);
        s.plays.push(play);
      }
    } catch {
      console.warn("[store] Skipped an unreadable line in plays.ndjson");
    }
  }
}

// Bring the in-memory copy up to date with the files on disk. Cheap when
// nothing changed (three stat calls). Also picks up writes made by another
// process on the same disk.
async function sync() {
  const s = state();
  const dir = dataDir();
  if (s.dir !== dir) {
    s.dir = dir;
    s.songs = new Map();
    s.users = new Map();
    s.plays = [];
    s.playIds = new Set();
    s.files = {};
    s.playsOffset = 0;
  }

  for (const [name, map, key] of [
    [SONGS_FILE, "songs", "songNumber"],
    [USERS_FILE, "users", "id"],
  ]) {
    const file = path.join(dir, name);
    const st = await statOrNull(file);
    const prev = s.files[name];
    if (!st) {
      if (prev) s[map] = new Map();
      delete s.files[name];
      continue;
    }
    if (prev && prev.mtimeMs === st.mtimeMs && prev.size === st.size) continue;
    const rows = await readJsonArray(file);
    s[map] = new Map(rows.map(row => [row[key], row]));
    s.files[name] = { mtimeMs: st.mtimeMs, size: st.size };
  }

  const playsFile = path.join(dir, PLAYS_FILE);
  const st = await statOrNull(playsFile);
  if (!st) {
    if (s.playsOffset) {
      s.plays = [];
      s.playIds = new Set();
      s.playsOffset = 0;
    }
    return s;
  }
  if (st.size < s.playsOffset) {
    // File was truncated or replaced: read it again from the start
    s.plays = [];
    s.playIds = new Set();
    s.playsOffset = 0;
  }
  if (st.size > s.playsOffset) {
    const handle = await fs.open(playsFile, "r");
    try {
      const length = st.size - s.playsOffset;
      const buffer = Buffer.alloc(length);
      await handle.read(buffer, 0, length, s.playsOffset);
      // Only consume complete lines; a line still being written stays for later
      const lastNewline = buffer.lastIndexOf(0x0a);
      if (lastNewline >= 0) {
        addPlayLines(s, buffer.subarray(0, lastNewline + 1).toString("utf8"));
        s.playsOffset += lastNewline + 1;
      }
    } finally {
      await handle.close();
    }
  }
  return s;
}

async function ensureDir() {
  await fs.mkdir(dataDir(), { recursive: true });
}

/* ------------------------------------------------------------------ */
/*  Public API (keep these signatures if you write another driver)     */
/* ------------------------------------------------------------------ */

// songs: [{ songNumber, title, artist, type }] already validated.
// Fields that are undefined keep their stored value.
// onlyIfMissing: create new songs but leave existing ones untouched.
export function upsertSongs(songs, { onlyIfMissing = false } = {}) {
  return exclusive(async () => {
    const s = await sync();
    const now = new Date().toISOString();
    let created = 0;
    let updated = 0;
    let unchanged = 0;
    for (const song of songs) {
      const prev = s.songs.get(song.songNumber);
      if (prev && onlyIfMissing) {
        unchanged++;
        continue;
      }
      const next = { ...prev };
      for (const [k, v] of Object.entries(song)) if (v !== undefined) next[k] = v;
      if (!prev) {
        next.createdAt = now;
        next.updatedAt = now;
        s.songs.set(song.songNumber, next);
        created++;
      } else if (["title", "artist", "type"].some(k => prev[k] !== next[k])) {
        next.updatedAt = now;
        s.songs.set(song.songNumber, next);
        updated++;
      } else {
        unchanged++;
      }
    }
    if (created || updated) {
      await ensureDir();
      await writeJsonAtomic(path.join(dataDir(), SONGS_FILE), [...s.songs.values()]);
      delete s.files[SONGS_FILE]; // force a re-stat next time
    }
    return { created, updated, unchanged };
  });
}

// users: [{ id, name }] already validated.
export function upsertUsers(users, { onlyIfMissing = false } = {}) {
  return exclusive(async () => {
    const s = await sync();
    const now = new Date().toISOString();
    let created = 0;
    let updated = 0;
    let unchanged = 0;
    for (const user of users) {
      const prev = s.users.get(user.id);
      if (!prev) {
        s.users.set(user.id, { ...user, createdAt: now, updatedAt: now });
        created++;
      } else if (!onlyIfMissing && user.name !== undefined && user.name !== prev.name) {
        s.users.set(user.id, { ...prev, name: user.name, updatedAt: now });
        updated++;
      } else {
        unchanged++;
      }
    }
    if (created || updated) {
      await ensureDir();
      await writeJsonAtomic(path.join(dataDir(), USERS_FILE), [...s.users.values()]);
      delete s.files[USERS_FILE];
    }
    return { created, updated, unchanged };
  });
}

// plays: [{ id, songNumber, userId, playedAt, deviceId?, room?,
//           song?: { title, artist, type }, userName?,
//           playCount?, songTitle?, artist? }] already validated.
// Plays whose id was already stored are skipped (safe to retry a batch).
// Unknown songs / users are created from the play when it carries a
// title + artist / userName; the catalogue is never overwritten by a play.
export function insertPlays(plays, { source } = {}) {
  return exclusive(async () => {
    const s = await sync();
    const receivedAt = new Date().toISOString();
    const accepted = [];
    const duplicates = [];
    const lines = [];
    const newSongs = [];
    const newUsers = [];

    for (const play of plays) {
      if (s.playIds.has(play.id) || accepted.includes(play.id)) {
        duplicates.push(play.id);
        continue;
      }
      const record = {
        id: play.id,
        songNumber: play.songNumber,
        userId: play.userId,
        playedAt: play.playedAt,
        receivedAt,
      };
      if (play.deviceId) record.deviceId = play.deviceId;
      if (play.room) record.room = play.room;
      // Only sent by /metrics/play-log (see normalizePlayLog)
      if (play.playCount !== undefined) record.playCount = play.playCount;
      if (play.songTitle) record.songTitle = play.songTitle;
      if (play.artist) record.artist = play.artist;
      if (source) record.source = source;
      lines.push(JSON.stringify(record));
      accepted.push(play.id);

      if (play.song && !s.songs.has(play.songNumber)
          && !newSongs.some(x => x.songNumber === play.songNumber)) {
        newSongs.push({ songNumber: play.songNumber, ...play.song });
      }
      if (play.userName && !s.users.has(play.userId)
          && !newUsers.some(x => x.id === play.userId)) {
        newUsers.push({ id: play.userId, name: play.userName });
      }
    }

    if (lines.length) {
      await ensureDir();
      const file = path.join(dataDir(), PLAYS_FILE);
      // If an earlier write was cut off mid-line (crash, full disk), start
      // on a fresh line so the torn line doesn't swallow our first play.
      const st = await statOrNull(file);
      const tornTail = st && st.size > s.playsOffset;
      await fs.appendFile(file, (tornTail ? "\n" : "") + lines.join("\n") + "\n");
      // Read our own lines back through sync() so the offset stays exact
      await sync();
    }
    return { accepted, duplicates, newSongs, newUsers };
  }).then(async result => {
    // Outside the exclusive block (these take it themselves)
    if (result.newSongs.length) await upsertSongs(result.newSongs, { onlyIfMissing: true });
    if (result.newUsers.length) await upsertUsers(result.newUsers, { onlyIfMissing: true });
    return {
      accepted: result.accepted,
      duplicates: result.duplicates,
      songsCreated: result.newSongs.length,
      usersCreated: result.newUsers.length,
    };
  });
}

export async function listSongs() {
  const s = await exclusive(sync);
  return [...s.songs.values()];
}

export async function listUsers() {
  const s = await exclusive(sync);
  return [...s.users.values()];
}

// Newest first. from/to are Dates (inclusive). limit caps the result.
export async function listPlays({ from, to, songNumber, userId, limit } = {}) {
  const s = await exclusive(sync);
  const fromMs = from ? from.getTime() : -Infinity;
  const toMs = to ? to.getTime() : Infinity;
  const rows = [];
  for (const p of s.plays) {
    const t = Date.parse(p.playedAt);
    if (t < fromMs || t > toMs) continue;
    if (songNumber && p.songNumber !== songNumber) continue;
    if (userId && p.userId !== userId) continue;
    rows.push(p);
  }
  rows.sort((a, b) => Date.parse(b.playedAt) - Date.parse(a.playedAt));
  return limit ? rows.slice(0, limit) : rows;
}

// Everything the admin pages need in one call.
export async function getSnapshot({ since } = {}) {
  const s = await exclusive(sync);
  const sinceMs = since ? since.getTime() : -Infinity;
  return {
    songs: [...s.songs.values()],
    users: [...s.users.values()],
    plays: sinceMs === -Infinity
      ? [...s.plays]
      : s.plays.filter(p => Date.parse(p.playedAt) >= sinceMs),
  };
}

export async function getStats() {
  const s = await exclusive(sync);
  let lastPlayedAt = null;
  let lastReceivedAt = null;
  let plays = 0;
  for (const p of s.plays) {
    plays += p.playCount ?? 1; // a log with play_count 3 is 3 plays
    if (!lastPlayedAt || Date.parse(p.playedAt) > Date.parse(lastPlayedAt)) lastPlayedAt = p.playedAt;
    if (!lastReceivedAt || p.receivedAt > lastReceivedAt) lastReceivedAt = p.receivedAt;
  }
  return {
    driver: "file",
    songs: s.songs.size,
    users: s.users.size,
    plays,
    logs: s.plays.length,
    lastPlayedAt,
    lastReceivedAt,
  };
}

/* ------------------------------------------------------------------ */
/*  Song groups made on the Settings page. The store only keeps the    */
/*  object; its shape and rules are in src/lib/admin/song-groups.js.   */
/* ------------------------------------------------------------------ */

// Returns the stored object, or null when nothing was saved yet.
// Throws when the file exists but cannot be read, so a damaged file is
// never silently replaced by an empty one.
async function readSongGroupsFile() {
  const file = path.join(dataDir(), SONG_GROUPS_FILE);
  let text;
  try {
    text = await fs.readFile(file, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw new Error(`Could not read ${file}: ${err.message}`);
  }
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch (err) {
    throw new Error(`Could not read ${file}: ${err.message}`);
  }
}

export function getSongGrouping() {
  return exclusive(readSongGroupsFile);
}

// update(current) gets the stored object (or null) and returns the object
// to store, or undefined to leave the file as it is. Runs after every
// earlier write, so two admins saving at once cannot lose each other's
// change. Resolves to whatever update returned.
export function updateSongGrouping(update) {
  return exclusive(async () => {
    const next = await update(await readSongGroupsFile());
    if (next !== undefined) {
      await ensureDir();
      await writeJsonAtomic(path.join(dataDir(), SONG_GROUPS_FILE), next);
    }
    return next;
  });
}
