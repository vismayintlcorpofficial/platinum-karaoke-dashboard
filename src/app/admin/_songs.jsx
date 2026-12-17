"use client";


// Local copy (not imported from ./_shared) to avoid an import cycle:
// _shared -> _data-context -> _songs
function cn(...xs) {
  return xs.filter(Boolean).join(" ");
}

/* ------------------------------------------------------------------ */
/*  Song grouping: the same song stored under several song numbers    */
/*  Shared by the Dashboard and Songs pages so they always agree.      */
/* ------------------------------------------------------------------ */

// Add only confirmed exceptions here. Songs with the same override value
// appear in one row even when their title or artist differs.
const SONG_GROUP_OVERRIDES = {
  // "song number": "shared-group-name",
};

function normalizeSongText(value) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function getSongGroups(songs) {
  const groups = new Map();

  songs.forEach(song => {
    const override = SONG_GROUP_OVERRIDES[song.songNumber];
    const key = override
      ? `manual:${override}`
      : `automatic:${normalizeSongText(song.title)}\u0000${normalizeSongText(song.artist)}`;
    const group = groups.get(key);

    if (group) {
      group.songs.push(song);
    } else {
      groups.set(key, { id: key, songs: [song] });
    }
  });

  return [...groups.values()];
}


function groupTitle(group) {
  return [...new Set(group.songs.map(song => song.title.trim()))].join(" / ");
}

function groupArtist(group) {
  return [...new Set(group.songs.map(song => song.artist))].join(" / ");
}

// Groups for one catalogue. Pages get these from useAdminData():
//   SONG_GROUPS       [{ id, songs: [song, ...] }]
//   GROUP_BY_NUMBER   Map songNumber -> group
//   getTopSongGroups  like getTopSongs, but versions of the same song
//                     are counted together
function buildSongIndex(songs) {
  const SONG_GROUPS = getSongGroups(songs);
  const GROUP_BY_NUMBER = new Map(
    SONG_GROUPS.flatMap(group => group.songs.map(s => [s.songNumber, group])),
  );

  function getTopSongGroups(records, limit = Infinity) {
    const counts = new Map();
    records.forEach(record => {
      const group = GROUP_BY_NUMBER.get(record.songNumber);
      if (group) counts.set(group, (counts.get(group) || 0) + 1);
    });
    const total = records.length || 1;
    return [...counts.entries()]
      .map(([group, plays]) => ({
        id: group.id,
        firstNumber: group.songs[0].songNumber,
        versions: group.songs.length,
        songNumber: group.songs.map(s => s.songNumber).join(", "),
        title: groupTitle(group),
        artist: groupArtist(group),
        types: group.songs.map(s => s.type),
        typeLabel: group.songs.map(s => s.type).join(", "),
        plays,
        pct: (plays / total) * 100,
      }))
      .sort((a, b) => b.plays - a.plays)
      .slice(0, limit);
  }

  return { SONG_GROUPS, GROUP_BY_NUMBER, getTopSongGroups };
}

/* ------------------------------------------------------------------ */
/*  Track type badge (MIDI / Train / Chorus / RS / PRS)                */
/* ------------------------------------------------------------------ */
const TYPE_STYLES = {
  MIDI: "bg-neutral-100 text-neutral-700",
  Train: "bg-sky-50 text-sky-700",
  Chorus: "bg-emerald-50 text-emerald-700",
  RS: "bg-rose-50 text-rose-700",
  PRS: "bg-violet-50 text-violet-700",
};

function TypeBadge({ type }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium",
        TYPE_STYLES[type] ?? "bg-neutral-100 text-neutral-600",
      )}
    >
      {type ?? "—"}
    </span>
  );
}

function TypeBadges({ types }) {
  return (
    <span className="flex flex-wrap gap-1">
      {types.map((type, i) => (
        <TypeBadge key={i} type={type} />
      ))}
    </span>
  );
}

function VersionsTag({ count }) {
  if (count < 2) return null;
  return (
    <span className="rounded-full bg-[var(--brand-primary)]/15 px-2 py-0.5 text-[11px] font-medium text-black">
      {count} versions
    </span>
  );
}

export {
  SONG_GROUP_OVERRIDES,
  getSongGroups,
  buildSongIndex,
  groupTitle,
  groupArtist,
  TypeBadge,
  TypeBadges,
  VersionsTag,
};
