import {
  MONTH_NAMES,
  WEEKDAY_LABELS,
  startOfDay,
  addDays,
  addMonths,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  daysInMonth,
  diffDaysInclusive,
  fmtDate,
  fmtDateFull,
  toInputDate,
} from "./dates";

/* ------------------------------------------------------------------ */
/*  Aggregation helpers.                                               */
/*  The two below need no data; the rest are created per dataset by    */
/*  createAnalytics(dataset) and reached in pages via useAdminData().  */
/* ------------------------------------------------------------------ */
function filterByRange(records, start, end) {
  return records.filter(r => r.playedAt >= start && r.playedAt <= end);
}
function getTotalPlays(records) {
  return records.length;
}

// dataset: the object from buildDataset() (src/lib/admin/dataset.js)
function createAnalytics({
  SONG_BY_NUMBER,
  PLAYBACK,
  PLAYS_BY_SONG,
  PLAYS_BY_USER,
  SONGS_BY_ARTIST,
  NOW,
}) {
  // Newest-first plays for a list of song numbers
  function playsForSongs(songNumbers) {
    const lists = songNumbers.map(n => PLAYS_BY_SONG.get(n) ?? []);
    if (lists.length === 1) return lists[0];
    return lists.flat().sort((a, b) => b.playedAt - a.playedAt);
  }
  function getUniqueSongs(records) {
    return new Set(records.map(r => r.songNumber)).size;
  }
  function getUniqueArtists(records) {
    return new Set(records.map(r => SONG_BY_NUMBER.get(r.songNumber)?.artist))
      .size;
  }
  function getTopSongs(records, limit = Infinity) {
    const counts = new Map();
    records.forEach(r =>
      counts.set(r.songNumber, (counts.get(r.songNumber) || 0) + 1),
    );
    const total = records.length || 1;
    return [...counts.entries()]
      .map(([songNumber, plays]) => {
        const song = SONG_BY_NUMBER.get(songNumber);
        return {
          songNumber,
          title: song?.title ?? "Unknown",
          artist: song?.artist ?? "Unknown",
          plays,
          pct: (plays / total) * 100,
        };
      })
      .sort((a, b) => b.plays - a.plays)
      .slice(0, limit);
  }
  function getTopArtists(records, limit = Infinity) {
    const counts = new Map();
    const songSets = new Map();
    records.forEach(r => {
      const song = SONG_BY_NUMBER.get(r.songNumber);
      if (!song) return;
      counts.set(song.artist, (counts.get(song.artist) || 0) + 1);
      if (!songSets.has(song.artist)) songSets.set(song.artist, new Set());
      songSets.get(song.artist).add(r.songNumber);
    });
    return [...counts.entries()]
      .map(([artist, plays]) => ({
        artist,
        plays,
        songs: songSets.get(artist)?.size ?? 0,
      }))
      .sort((a, b) => b.plays - a.plays)
      .slice(0, limit);
  }
  // Generic bucketed series: daily buckets if range <= 62 days, else monthly buckets
  function getPlaybackSeries(records, start, end) {
    const spanDays = diffDaysInclusive(start, end);
    if (spanDays <= 62) {
      const buckets = [];
      for (let i = 0; i < spanDays; i++) {
        const day = addDays(start, i);
        const label =
          spanDays <= 7 ? WEEKDAY_LABELS[(day.getDay() + 6) % 7] : fmtDate(day);
        buckets.push({
          key: toInputDate(day),
          label,
          fullLabel: fmtDateFull(day),
          plays: 0,
        });
      }
      const index = new Map(buckets.map((b, i) => [b.key, i]));
      records.forEach(r => {
        const key = toInputDate(startOfDay(r.playedAt));
        const i = index.get(key);
        if (i !== undefined) buckets[i].plays += 1;
      });
      return buckets;
    }
    const buckets = [];
    let cursor = startOfMonth(start);
    while (cursor <= end) {
      const label = `${MONTH_NAMES[cursor.getMonth()].slice(0, 3)} '${String(cursor.getFullYear()).slice(2)}`;
      buckets.push({
        key: `${cursor.getFullYear()}-${cursor.getMonth()}`,
        label,
        fullLabel: `${MONTH_NAMES[cursor.getMonth()]} ${cursor.getFullYear()}`,
        plays: 0,
      });
      cursor = addMonths(cursor, 1);
    }
    const index = new Map(buckets.map((b, i) => [b.key, i]));
    records.forEach(r => {
      const key = `${r.playedAt.getFullYear()}-${r.playedAt.getMonth()}`;
      const i = index.get(key);
      if (i !== undefined) buckets[i].plays += 1;
    });
    return buckets;
  }
  function getWeekSeries(weekStart) {
    const start = startOfWeek(weekStart);
    const end = endOfWeek(weekStart);
    const records = filterByRange(PLAYBACK, start, end);
    return {
      start,
      end,
      series: getPlaybackSeries(records, start, end),
      records,
    };
  }
  function getMonthSeries(monthDate) {
    const start = startOfMonth(monthDate);
    const end = endOfMonth(monthDate);
    const records = filterByRange(PLAYBACK, start, end);
    const n = daysInMonth(monthDate.getFullYear(), monthDate.getMonth());
    const buckets = Array.from({ length: n }, (_, i) => ({
      key: i + 1,
      label: String(i + 1),
      plays: 0,
    }));
    records.forEach(r => {
      buckets[r.playedAt.getDate() - 1].plays += 1;
    });
    return { start, end, series: buckets, records };
  }
  function getSongStats(songNumber) {
    const all = PLAYS_BY_SONG.get(songNumber) ?? [];
    const today = all.filter(
      r => r.playedAt.toDateString() === NOW.toDateString(),
    ).length;
    const weekAgo = addDays(NOW, -7);
    const monthAgo = addDays(NOW, -30);
    const thisWeek = all.filter(r => r.playedAt >= weekAgo).length;
    const thisMonth = all.filter(r => r.playedAt >= monthAgo).length;
    const first = all.length ? all[all.length - 1].playedAt : null;
    const spanDays = first ? Math.max(1, diffDaysInclusive(first, NOW)) : 1;
    return {
      totalPlays: all.length,
      today,
      thisWeek,
      thisMonth,
      avgDaily: all.length / spanDays,
      records: all,
    };
  }

  function getArtistStats(artist) {
    const songs = SONGS_BY_ARTIST.get(artist) ?? [];
    const all = playsForSongs(songs.map(s => s.songNumber));
    const today = new Date(NOW);
    today.setHours(0, 0, 0, 0);
    const weekAgo = addDays(NOW, -7);
    const monthAgo = addDays(NOW, -30);
    const yearAgo = addDays(NOW, -365);
    return {
      totalSongs: songs.length,
      totalPlays: all.length,
      thisDay: all.filter(r => r.playedAt >= today).length,
      thisWeek: all.filter(r => r.playedAt >= weekAgo).length,
      thisMonth: all.filter(r => r.playedAt >= monthAgo).length,
      thisYear: all.filter(r => r.playedAt >= yearAgo).length,
      records: all,
      songs,
    };
  }

  function getUserStats(userId) {
    const all = PLAYS_BY_USER.get(userId) ?? [];
    const today = new Date(NOW);
    today.setHours(0, 0, 0, 0);
    const weekAgo = addDays(NOW, -7);
    const monthAgo = addDays(NOW, -30);
    const yearAgo = addDays(NOW, -365);
    return {
      totalPlays: all.length,
      uniqueSongs: new Set(all.map(r => r.songNumber)).size,
      thisDay: all.filter(r => r.playedAt >= today).length,
      thisWeek: all.filter(r => r.playedAt >= weekAgo).length,
      thisMonth: all.filter(r => r.playedAt >= monthAgo).length,
      thisYear: all.filter(r => r.playedAt >= yearAgo).length,
      lastPlayed: all[0]?.playedAt ?? null,
      records: all,
    };
  }

  return {
    filterByRange,
    getTotalPlays,
    playsForSongs,
    getUniqueSongs,
    getUniqueArtists,
    getTopSongs,
    getTopArtists,
    getPlaybackSeries,
    getWeekSeries,
    getMonthSeries,
    getSongStats,
    getArtistStats,
    getUserStats,
  };
}

export { filterByRange, getTotalPlays, createAnalytics };
