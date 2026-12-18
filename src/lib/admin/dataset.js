/* ------------------------------------------------------------------ */
/*  The admin dataset: what the server sends to the admin pages.       */
/*  Safe to import anywhere (no secrets, no node: modules).            */
/*                                                                     */
/*  serializeDataset() runs on the server and packs songs, users and   */
/*  plays into compact arrays. buildDataset() runs in the browser and  */
/*  unpacks them into the shapes the pages use:                        */
/*    SONGS        [{ songNumber, title, artist, type }]               */
/*    USERS        [{ id, name }]                                      */
/*    PLAYBACK     [{ id, userId, songNumber, playedAt: Date }] newest */
/*                 first                                               */
/*    ARTIST_NAMES every artist in the catalogue                       */
/*    SONG_GROUPING the song groups saved on the Settings page         */
/*                 (shape: src/lib/admin/song-groups.js)               */
/*  plus lookup maps (SONG_BY_NUMBER, USER_BY_ID, PLAYS_BY_SONG,       */
/*  PLAYS_BY_USER, SONGS_BY_ARTIST) so pages never scan every play     */
/*  once per row.                                                      */
/* ------------------------------------------------------------------ */

import { emptyGrouping, sanitizeGrouping } from "./song-groups";

const UNKNOWN_ARTIST = "Unknown artist";

function toMs(value) {
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

// songs/users/plays: as stored (playedAt may be a Date or an ISO string)
// grouping: saved song groups, already checked by sanitizeGrouping()
export function serializeDataset({ songs, users, plays, grouping, now = new Date(), meta = {} }) {
  return {
    now: now.getTime(),
    meta,
    grouping: grouping ?? emptyGrouping(),
    songs: songs.map(s => [s.songNumber, s.title, s.artist, s.type ?? null]),
    users: users.map(u => [u.id, u.name]),
    plays: plays.flatMap(p => {
      const row = [p.id, p.userId, p.songNumber, toMs(p.playedAt)];
      const count = p.playCount ?? 1;
      if (count <= 1) return [row];
      // One log that stands for several plays (play_count from the app):
      // repeat it so every chart and table counts it that many times.
      return Array.from({ length: count }, (_, i) =>
        i === 0 ? row : [`${p.id}#${i + 1}`, row[1], row[2], row[3]],
      );
    }),
  };
}

export function buildDataset(payload) {
  const now = new Date(payload.now);
  const songs = payload.songs.map(([songNumber, title, artist, type]) => ({
    songNumber,
    title,
    artist,
    type: type ?? undefined,
  }));
  const users = payload.users.map(([id, name]) => ({ id, name }));
  const playback = payload.plays
    .map(([id, userId, songNumber, playedAt]) => ({
      id,
      userId,
      songNumber,
      playedAt: new Date(playedAt),
    }))
    .sort((a, b) => b.playedAt - a.playedAt);

  // Plays can mention songs or singers the server hasn't been told about
  // yet. Add placeholders so those plays still count on every page.
  const songByNumber = new Map(songs.map(s => [s.songNumber, s]));
  const userById = new Map(users.map(u => [u.id, u]));
  for (const play of playback) {
    if (!songByNumber.has(play.songNumber)) {
      const song = {
        songNumber: play.songNumber,
        title: `Song #${play.songNumber}`,
        artist: UNKNOWN_ARTIST,
        type: undefined,
        placeholder: true,
      };
      songs.push(song);
      songByNumber.set(song.songNumber, song);
    }
    if (!userById.has(play.userId)) {
      const user = { id: play.userId, name: play.userId, placeholder: true };
      users.push(user);
      userById.set(user.id, user);
    }
  }

  // Lookup maps. PLAYBACK is newest first, so each list is too.
  const playsBySong = new Map();
  const playsByUser = new Map();
  for (const play of playback) {
    if (!playsBySong.has(play.songNumber)) playsBySong.set(play.songNumber, []);
    playsBySong.get(play.songNumber).push(play);
    if (!playsByUser.has(play.userId)) playsByUser.set(play.userId, []);
    playsByUser.get(play.userId).push(play);
  }
  const songsByArtist = new Map();
  for (const song of songs) {
    if (!songsByArtist.has(song.artist)) songsByArtist.set(song.artist, []);
    songsByArtist.get(song.artist).push(song);
  }
  const artistNames = [...songsByArtist.keys()];

  return {
    NOW: now,
    META: payload.meta ?? {},
    SONGS: songs,
    SONG_BY_NUMBER: songByNumber,
    USERS: users,
    USER_BY_ID: userById,
    PLAYBACK: playback,
    PLAYS_BY_SONG: playsBySong,
    PLAYS_BY_USER: playsByUser,
    SONGS_BY_ARTIST: songsByArtist,
    ARTIST_NAMES: artistNames,
    // Always the full, current shape, even when the payload was made by
    // an older version of the server code (a page left open across an
    // update): pages can rely on every field being there.
    SONG_GROUPING: sanitizeGrouping(payload.grouping),
  };
}
