/* ------------------------------------------------------------------ */
/*  Validation + normalisation for data received through the API.      */
/*  Each normalize* returns { value } or { errors: [{ field, message }] }*/
/* ------------------------------------------------------------------ */
import { createHash } from "node:crypto";

export const KNOWN_SONG_TYPES = ["MIDI", "Train", "Chorus", "RS", "PRS"];
export const GUEST_USER_ID = "GUEST";

const SONG_NUMBER_RE = /^[A-Za-z0-9._-]{1,32}$/;
const ID_RE = /^[A-Za-z0-9._:@-]{1,64}$/;
const PLAY_ID_RE = /^[A-Za-z0-9._:-]{1,100}$/;
// ISO 8601 date-time that says which time zone it is in (Z or +08:00)
const ISO_WITH_ZONE_RE =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/i;
const MAX_FUTURE_MS = 5 * 60 * 1000; // allow 5 minutes of clock drift
const EARLIEST = Date.UTC(2000, 0, 1);

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function cleanText(value) {
  return String(value).replace(/\s+/g, " ").trim();
}

// Optional/required text field. Returns undefined when absent.
function text(input, field, errors, { required = false, max = 200 } = {}) {
  const raw = input[field];
  if (raw === undefined || raw === null || raw === "") {
    if (required) errors.push({ field, message: "is required" });
    return undefined;
  }
  if (typeof raw !== "string" && typeof raw !== "number") {
    errors.push({ field, message: "must be a string" });
    return undefined;
  }
  const value = cleanText(raw);
  if (!value) {
    if (required) errors.push({ field, message: "is required" });
    return undefined;
  }
  if (value.length > max) {
    errors.push({ field, message: `must be at most ${max} characters` });
    return undefined;
  }
  return value;
}

function songNumber(input, errors, field = "songNumber") {
  const value = text(input, field, errors, { required: true, max: 32 });
  if (value !== undefined && !SONG_NUMBER_RE.test(value)) {
    errors.push({ field, message: "may only contain letters, digits, '.', '_' and '-'" });
    return undefined;
  }
  return value;
}

// Accepts any case ("midi" -> "MIDI"); unknown types are kept as sent.
function songType(input, errors) {
  const value = text(input, "type", errors, { max: 20 });
  if (value === undefined) return undefined;
  return KNOWN_SONG_TYPES.find(t => t.toLowerCase() === value.toLowerCase()) ?? value;
}

export function normalizeSong(input) {
  if (!isPlainObject(input)) return { errors: [{ field: "", message: "must be an object" }] };
  const errors = [];
  const value = {
    songNumber: songNumber(input, errors),
    title: text(input, "title", errors, { required: true }),
    artist: text(input, "artist", errors, { required: true }),
    type: songType(input, errors),
  };
  return errors.length ? { errors } : { value };
}

export function normalizeUser(input) {
  if (!isPlainObject(input)) return { errors: [{ field: "", message: "must be an object" }] };
  const errors = [];
  const id = text(input, "id", errors, { required: true, max: 64 });
  if (id !== undefined && !ID_RE.test(id)) {
    errors.push({ field: "id", message: "may only contain letters, digits and . _ : @ -" });
  }
  const name = text(input, "name", errors, { required: true, max: 120 });
  return errors.length ? { errors } : { value: { id, name } };
}

function playedAt(input, errors, now) {
  const raw = input.playedAt;
  if (raw === undefined || raw === null || raw === "") {
    errors.push({ field: "playedAt", message: "is required" });
    return undefined;
  }
  let ms;
  if (typeof raw === "number") {
    // Unix time: milliseconds, or seconds if it looks like seconds
    ms = raw < 1e11 ? raw * 1000 : raw;
  } else if (typeof raw === "string" && ISO_WITH_ZONE_RE.test(raw.trim())) {
    ms = Date.parse(raw.trim().replace(" ", "T"));
  } else {
    errors.push({
      field: "playedAt",
      message: "must be an ISO 8601 date-time with a time zone (e.g. 2026-11-27T21:15:00+08:00) or Unix time",
    });
    return undefined;
  }
  if (!Number.isFinite(ms)) {
    errors.push({ field: "playedAt", message: "is not a valid date" });
    return undefined;
  }
  if (ms < EARLIEST) {
    errors.push({ field: "playedAt", message: "is before the year 2000" });
    return undefined;
  }
  if (ms > now.getTime() + MAX_FUTURE_MS) {
    errors.push({ field: "playedAt", message: "is in the future (check the sender's clock)" });
    return undefined;
  }
  return new Date(ms).toISOString();
}

// Stable id for plays sent without one, so a retried request is not
// counted twice. Same device + user + song + second = same play.
function derivePlayId(play, prefix = "auto-") {
  const basis = [play.deviceId ?? "", play.userId, play.songNumber, play.playedAt].join("|");
  return prefix + createHash("sha256").update(basis).digest("hex").slice(0, 32);
}

export function normalizePlay(input, now = new Date()) {
  if (!isPlainObject(input)) return { errors: [{ field: "", message: "must be an object" }] };
  const errors = [];

  const id = text(input, "id", errors, { max: 100 });
  if (id !== undefined && !PLAY_ID_RE.test(id)) {
    errors.push({ field: "id", message: "may only contain letters, digits and . _ : -" });
  }

  const userId = text(input, "userId", errors, { max: 64 });
  if (userId !== undefined && !ID_RE.test(userId)) {
    errors.push({ field: "userId", message: "may only contain letters, digits and . _ : @ -" });
  }
  const userName = text(input, "userName", errors, { max: 120 });

  const play = {
    songNumber: songNumber(input, errors),
    userId: userId ?? GUEST_USER_ID,
    playedAt: playedAt(input, errors, now),
    deviceId: text(input, "deviceId", errors, { max: 64 }),
    room: text(input, "room", errors, { max: 64 }),
  };

  // Optional song details, so a song missing from the catalogue still
  // shows with its real title. Either flat or nested under "song".
  const songSource = isPlainObject(input.song) ? input.song : input;
  const title = text(songSource, "title", errors);
  const artist = text(songSource, "artist", errors);
  const type = songType(songSource, errors);
  if (title && artist) play.song = { title, artist, type };

  if (userName) play.userName = userName;
  else if (play.userId === GUEST_USER_ID) play.userName = "Guest";

  if (errors.length) return { errors };
  play.id = id ?? derivePlayId(play);
  return { value: play };
}

/* ------------------------------------------------------------------ */
/*  Play log from the Android app (POST /metrics/play-log).            */
/*  Field names follow the Korea team's spec (snake_case):             */
/*    user_id, played_at, song_number, song_title, artist,             */
/*    play_count, device_id                                            */
/* ------------------------------------------------------------------ */
export const MAX_PLAY_COUNT = 1000;

const PLAY_LOG_FIELD_NAMES = {
  songNumber: "song_number",
  playedAt: "played_at",
  userId: "user_id",
  deviceId: "device_id",
  title: "song_title",
  artist: "artist",
};

export function normalizePlayLog(input, now = new Date()) {
  if (!isPlainObject(input)) return { errors: [{ field: "", message: "must be a JSON object" }] };

  // Reuse the play rules, then report errors under the app's field names
  const result = normalizePlay(
    {
      songNumber: input.song_number,
      playedAt: input.played_at,
      userId: input.user_id,
      deviceId: input.device_id,
      title: input.song_title,
      artist: input.artist,
    },
    now,
  );
  const errors = (result.errors ?? []).map(e => ({
    field: PLAY_LOG_FIELD_NAMES[e.field] ?? e.field,
    message: e.message,
  }));

  // play_count: how many plays this log stands for. Left out = 1.
  let playCount = 1;
  const rawCount = input.play_count;
  if (rawCount !== undefined && rawCount !== null && rawCount !== "") {
    const n = typeof rawCount === "string" ? Number(rawCount) : rawCount;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > MAX_PLAY_COUNT) {
      errors.push({
        field: "play_count",
        message: `must be a whole number from 1 to ${MAX_PLAY_COUNT}`,
      });
    } else {
      playCount = n;
    }
  }
  if (errors.length) return { errors };

  const play = result.value;
  // The app sends no id, so the log id is worked out from the log itself:
  // the same log sent twice (a retry) gets the same id and is stored once.
  play.id = derivePlayId(play, "log_");
  play.playCount = playCount;
  // Kept on the log as sent, like the play_logs table in the spec
  const songTitle = text(input, "song_title", []);
  const artist = text(input, "artist", []);
  if (songTitle) play.songTitle = songTitle;
  if (artist) play.artist = artist;
  return { value: play };
}
