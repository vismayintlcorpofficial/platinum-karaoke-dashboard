/* ------------------------------------------------------------------ */
/*  Song grouping: one row for the same song stored under several     */
/*  song numbers. Safe to import anywhere (no secrets, no node:).     */
/*                                                                     */
/*  AUTOMATIC  songs whose title and artist match (ignoring case and   */
/*             extra spaces) are always one group.                     */
/*  MANUAL     groups made on the Settings page join automatic groups  */
/*             together: a title written a little differently, or the  */
/*             same song by another artist. They are saved by the      */
/*             server (see src/lib/admin/grouping-store.js) as:        */
/*                                                                     */
/*    { version: 1,                                                    */
/*      groups: [{ id, title, artist, songNumbers, updatedAt,         */
/*                 updatedBy }],                                       */
/*      separated: ["<song number>", ...],                             */
/*      dismissed: ["<suggestion id>", ...],                           */
/*      history: [{ id, at, by, name, action, title, songNumbers,     */
/*                  previousTitle?, artist?, previousArtist? }] }      */
/*                                                                     */
/*  title / artist are what the group is shown as (null = list every   */
/*  different one). separated holds song numbers taken out of the      */
/*  automatic grouping ("Ungroup" on an automatic group): each counts  */
/*  as its own song unless it is put in a manual group. dismissed      */
/*  holds suggestions the admin marked as "not the same song", so      */
/*  they are not offered again. history is a record of who grouped or  */
/*  ungrouped what and when, oldest first (see HISTORY_ACTIONS); the   */
/*  Settings page lists it and the bell in the header shows the        */
/*  newest entries.                                                    */
/* ------------------------------------------------------------------ */

export const GROUPING_LIMITS = {
  groups: 5000,
  songsPerGroup: 300,
  separated: 20000,
  dismissed: 5000,
  history: 200, // older entries are dropped
  historySongs: 50, // song numbers kept per entry
  text: 200, // same as a song title / artist in the API
  signature: 4000,
};

export const SUGGESTION_KINDS = ["spelling", "similar", "artist"];

const SONG_NUMBER_RE = /^[A-Za-z0-9._-]{1,32}$/;
const GROUP_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

// What a history entry can record:
//   grouped    a new group was made by hand (songNumbers: all of it)
//   added      songs were added to a group
//   removed    songs were taken out of a group, the rest stay grouped
//   renamed    the name or artist a group is shown as was changed
//   ungrouped  a group made by hand was undone
//   separated  song numbers were taken out of an automatic group
//   rejoined   those song numbers are grouped automatically again
export const HISTORY_ACTIONS = [
  "grouped",
  "added",
  "removed",
  "renamed",
  "ungrouped",
  "separated",
  "rejoined",
];

export function emptyGrouping() {
  return { version: 1, groups: [], separated: [], dismissed: [], history: [] };
}

/* ------------------------------------------------------------------ */
/*  Text keys                                                          */
/* ------------------------------------------------------------------ */

// Exact match used by the automatic grouping: case and extra spaces only.
export function normalizeSongText(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

// Songs with the same exactKey are one automatic group
export function exactKey(song) {
  return `${normalizeSongText(song.title)}\u0000${normalizeSongText(song.artist)}`;
}

// Looser match used for suggestions: also ignores apostrophes, spaces,
// punctuation and accents, and reads "&" as "and".
//   "Don't Stop  Believin'" -> "dontstopbelievin"
//   "Rocket Man" / "Rocketman" -> "rocketman"
export function looseKey(value) {
  const exact = normalizeSongText(value);
  const loose = exact
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, "");
  // A title made only of punctuation ("?", "...") keeps its exact form
  return loose || exact;
}

// "Livin' on a Prayer (Karaoke Version)" -> "Livin' on a Prayer"
function withoutBrackets(value) {
  const stripped = String(value ?? "").replace(/[([{][^)\]}]*[)\]}]/g, " ");
  return normalizeSongText(stripped) ? stripped : value;
}

function digitsOf(key) {
  return key.replace(/\D+/g, "");
}

// Number of single-letter edits between a and b, or Infinity when it is
// more than `max` (stops early, so it stays fast on long titles).
function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return Infinity;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      row.push(value);
      if (value < best) best = value;
    }
    if (best > max) return Infinity;
    prev = row;
  }
  return prev[b.length] <= max ? prev[b.length] : Infinity;
}

// Two loose title keys that are probably the same title with a typo:
// "dontstopbelieving" / "dontstopbelievin". Short titles are skipped
// ("Stay" / "Star"), and so are titles that differ in a number
// ("Part 1" / "Part 2").
function isNearTitle(a, b) {
  const shortest = Math.min(a.length, b.length);
  if (shortest < 5) return false;
  if (digitsOf(a) !== digitsOf(b)) return false;
  return editDistance(a, b, shortest >= 10 ? 2 : 1) !== Infinity;
}

/* ------------------------------------------------------------------ */
/*  Reading saved settings                                             */
/* ------------------------------------------------------------------ */

function cleanLabel(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).replace(/\s+/g, " ").trim();
  return text ? text.slice(0, GROUPING_LIMITS.text) : null;
}

function cleanSongNumbers(value, max = GROUPING_LIMITS.songsPerGroup) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  for (const item of value) {
    if (typeof item !== "string" && typeof item !== "number") continue;
    const number = String(item).trim();
    if (SONG_NUMBER_RE.test(number)) seen.add(number);
    if (seen.size >= max) break;
  }
  return [...seen];
}

// Accepts anything (a hand-edited file, an old version, user input) and
// returns settings in the shape described at the top of this file.
// A song number can only be in one group: the first one that lists it.
export function sanitizeGrouping(raw) {
  const result = emptyGrouping();
  if (!raw || typeof raw !== "object") return result;

  const usedIds = new Set();
  const usedNumbers = new Set();
  for (const item of Array.isArray(raw.groups) ? raw.groups : []) {
    if (!item || typeof item !== "object") continue;
    if (result.groups.length >= GROUPING_LIMITS.groups) break;
    const id = typeof item.id === "string" ? item.id : "";
    if (!GROUP_ID_RE.test(id) || usedIds.has(id)) continue;
    const songNumbers = cleanSongNumbers(item.songNumbers).filter(
      number => !usedNumbers.has(number),
    );
    if (songNumbers.length < 2) continue;
    usedIds.add(id);
    songNumbers.forEach(number => usedNumbers.add(number));
    result.groups.push({
      id,
      title: cleanLabel(item.title),
      artist: cleanLabel(item.artist),
      songNumbers,
      updatedAt: typeof item.updatedAt === "string" ? item.updatedAt.slice(0, 40) : null,
      updatedBy: cleanLabel(item.updatedBy),
    });
  }

  result.separated = cleanSongNumbers(raw.separated, GROUPING_LIMITS.separated);

  const dismissed = new Set();
  for (const item of Array.isArray(raw.dismissed) ? raw.dismissed : []) {
    if (typeof item !== "string" || !item) continue;
    if (item.length > GROUPING_LIMITS.signature) continue;
    dismissed.add(item);
    if (dismissed.size >= GROUPING_LIMITS.dismissed) break;
  }
  result.dismissed = [...dismissed];

  const seenEntries = new Set();
  for (const item of Array.isArray(raw.history) ? raw.history : []) {
    if (!item || typeof item !== "object") continue;
    const id = typeof item.id === "string" ? item.id : "";
    if (!GROUP_ID_RE.test(id) || seenEntries.has(id)) continue;
    if (!HISTORY_ACTIONS.includes(item.action)) continue;
    if (typeof item.at !== "string" || Number.isNaN(Date.parse(item.at))) continue;
    seenEntries.add(id);
    const entry = {
      id,
      at: item.at.slice(0, 40),
      by: cleanLabel(item.by),
      name: cleanLabel(item.name),
      action: item.action,
      title: cleanLabel(item.title),
      songNumbers: cleanSongNumbers(item.songNumbers, GROUPING_LIMITS.historySongs),
      // How many songs it was about, when more than are listed
      count: Number.isInteger(item.count) && item.count > 0 ? item.count : undefined,
    };
    if (item.action === "renamed") {
      entry.previousTitle = cleanLabel(item.previousTitle);
      entry.artist = cleanLabel(item.artist);
      entry.previousArtist = cleanLabel(item.previousArtist);
    }
    result.history.push(entry);
  }
  result.history = result.history.slice(-GROUPING_LIMITS.history);
  return result;
}

/* ------------------------------------------------------------------ */
/*  Changing saved settings                                            */
/* ------------------------------------------------------------------ */

function newGroupId(taken) {
  for (;;) {
    const id = `g_${Math.random().toString(36).slice(2, 10)}`;
    if (!taken.has(id)) return id;
  }
}

// Returns { grouping } with the change applied, or { error: "..." }.
// Grouping and ungrouping also add to grouping.history: who (by: email,
// name), when (now) and what. A change that alters nothing adds nothing.
// change:
//   { type: "save", id?, title, artist, songNumbers, absorb? }
//       creates a group, or replaces the one with that id. absorb lists
//       other group ids that are merged into it (they are removed).
//   { type: "delete", id }          ungroup a manual group
//   { type: "separate", songNumbers }  ungroup an automatic group: these
//                                      songs each count on their own
//   { type: "rejoin", songNumbers }    group them automatically again
//   { type: "dismiss", signature }    stop suggesting this set of songs
//   { type: "undismiss", signature }  suggest it again
//   { type: "restore" }               suggest every dismissed one again
export function applyGroupingChange(
  current,
  change,
  { by = null, name = null, now = new Date() } = {},
) {
  const grouping = sanitizeGrouping(current);
  if (!change || typeof change !== "object") return { error: "Nothing to change." };

  // History entries for this change, added by saved()
  const events = [];
  const note = (action, title, songNumbers, more = {}) =>
    events.push({ action, title, songNumbers, ...more });
  const saved = (next, extra = {}) => {
    if (events.length === 0) return { grouping: next, ...extra };
    const stamp = now.getTime().toString(36);
    const entries = events.map((event, index) => ({
      ...event,
      id: `h_${stamp}_${index}${Math.random().toString(36).slice(2, 7)}`,
      at: now.toISOString(),
      by: cleanLabel(by),
      name: cleanLabel(name),
      count: event.songNumbers.length,
      songNumbers: event.songNumbers.slice(0, GROUPING_LIMITS.historySongs),
    }));
    return {
      grouping: {
        ...next,
        history: [...next.history, ...entries].slice(-GROUPING_LIMITS.history),
      },
      ...extra,
    };
  };

  if (change.type === "save") {
    const absorb = new Set(
      (Array.isArray(change.absorb) ? change.absorb : []).filter(id => id !== change.id),
    );
    const existing = change.id
      ? grouping.groups.find(group => group.id === change.id)
      : null;
    if (change.id && !existing) {
      return { error: "That group no longer exists. Refresh the page and try again." };
    }

    // Songs of the absorbed groups come along, including ones this
    // browser could not see (outside the loaded history).
    const requested = Array.isArray(change.songNumbers) ? change.songNumbers : [];
    const absorbed = grouping.groups
      .filter(group => absorb.has(group.id))
      .flatMap(group => group.songNumbers);
    const wanted = [...requested, ...absorbed];
    if (new Set(wanted.map(String)).size > GROUPING_LIMITS.songsPerGroup) {
      return { error: `A group can hold at most ${GROUPING_LIMITS.songsPerGroup} song numbers.` };
    }
    const songNumbers = cleanSongNumbers(wanted);
    if (songNumbers.length < 2) {
      return { error: "Pick at least two songs to group." };
    }

    const members = new Set(songNumbers);
    const record = {
      id: existing?.id ?? newGroupId(new Set(grouping.groups.map(group => group.id))),
      title: cleanLabel(change.title),
      artist: cleanLabel(change.artist),
      songNumbers,
      updatedAt: now.toISOString(),
      updatedBy: cleanLabel(by),
    };

    const groups = [];
    let placed = false;
    for (const group of grouping.groups) {
      if (group.id === record.id) {
        groups.push(record);
        placed = true;
        continue;
      }
      if (absorb.has(group.id)) continue;
      // A song moves to the group it was just put in
      const rest = group.songNumbers.filter(number => !members.has(number));
      if (rest.length >= 2) groups.push({ ...group, songNumbers: rest });
    }
    if (!placed) groups.push(record);
    if (groups.length > GROUPING_LIMITS.groups) {
      return { error: `There can be at most ${GROUPING_LIMITS.groups} groups.` };
    }

    if (!existing) {
      note("grouped", record.title, songNumbers);
    } else {
      const before = new Set(existing.songNumbers);
      const added = songNumbers.filter(number => !before.has(number));
      const removed = existing.songNumbers.filter(number => !members.has(number));
      if (added.length) note("added", record.title, added);
      if (removed.length) note("removed", record.title, removed);
      if (existing.title !== record.title || existing.artist !== record.artist) {
        note("renamed", record.title, songNumbers, {
          previousTitle: existing.title,
          artist: record.artist,
          previousArtist: existing.artist,
        });
      }
    }
    return saved({ ...grouping, groups }, { group: record });
  }

  if (change.type === "delete") {
    const gone = grouping.groups.find(group => group.id === change.id);
    if (gone) note("ungrouped", gone.title, gone.songNumbers);
    const groups = grouping.groups.filter(group => group.id !== change.id);
    return saved({ ...grouping, groups });
  }

  if (change.type === "separate" || change.type === "rejoin") {
    const numbers = cleanSongNumbers(change.songNumbers, GROUPING_LIMITS.separated);
    if (numbers.length === 0) return { error: "No songs were chosen." };
    const separated = new Set(grouping.separated);
    // Only the ones this really changes go in the history
    const changed = numbers.filter(number =>
      change.type === "separate" ? !separated.has(number) : separated.has(number),
    );
    numbers.forEach(number =>
      change.type === "separate" ? separated.add(number) : separated.delete(number),
    );
    if (separated.size > GROUPING_LIMITS.separated) {
      return { error: "Too many songs are kept separate. Group some again first." };
    }
    if (changed.length) {
      note(change.type === "separate" ? "separated" : "rejoined", null, changed);
    }
    return saved({ ...grouping, separated: [...separated] });
  }

  if (change.type === "dismiss") {
    const signature = change.signature;
    if (typeof signature !== "string" || !signature
        || signature.length > GROUPING_LIMITS.signature) {
      return { error: "That suggestion could not be hidden." };
    }
    if (grouping.dismissed.includes(signature)) return { grouping };
    if (grouping.dismissed.length >= GROUPING_LIMITS.dismissed) {
      return { error: "Too many hidden suggestions. Show them again first." };
    }
    return { grouping: { ...grouping, dismissed: [...grouping.dismissed, signature] } };
  }

  if (change.type === "undismiss") {
    const dismissed = grouping.dismissed.filter(item => item !== change.signature);
    return { grouping: { ...grouping, dismissed } };
  }

  if (change.type === "restore") {
    return { grouping: { ...grouping, dismissed: [] } };
  }

  return { error: "Unknown change." };
}

/* ------------------------------------------------------------------ */
/*  Building the groups                                                */
/* ------------------------------------------------------------------ */

// songs: [{ songNumber, title, artist, type }]
// Returns [{ id, songs, parts, manual, manualId?, title?, artist? }]
//   songs   every song number in the group, in catalogue order
//   parts   the automatic groups inside it: [{ key, songs }]. One for an
//           automatic group, two or more once groups are joined by hand.
//   id      stable for as long as the group exists ("automatic:..." or
//           "manual:<saved id>")
export function getSongGroups(songs, grouping) {
  const parts = [];
  const partByKey = new Map();
  const partIndexByNumber = new Map();
  const separated = new Set(grouping?.separated ?? []);
  songs.forEach(song => {
    // A song taken out of the automatic grouping is a part of its own
    const key = separated.has(song.songNumber)
      ? `single:${song.songNumber}`
      : exactKey(song);
    let index = partByKey.get(key);
    if (index === undefined) {
      index = parts.length;
      partByKey.set(key, index);
      parts.push({ key, songs: [] });
    }
    parts[index].songs.push(song);
    partIndexByNumber.set(song.songNumber, index);
  });

  // Join the parts that a saved group links. The lowest index is always
  // the root, so a joined group stays where its first song was.
  const parent = parts.map((_, i) => i);
  const find = i => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const saved = grouping?.groups ?? [];
  const anchors = [];
  saved.forEach(record => {
    const indexes = [
      ...new Set(
        record.songNumbers
          .map(number => partIndexByNumber.get(number))
          .filter(index => index !== undefined),
      ),
    ];
    if (indexes.length < 2) return; // nothing to join in this catalogue
    indexes.forEach(index => {
      const a = find(indexes[0]);
      const b = find(index);
      if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
    });
    anchors.push([record, indexes[0]]);
  });
  // If two saved groups ended up joined, the first one names the result
  const recordByRoot = new Map();
  anchors.forEach(([record, index]) => {
    const root = find(index);
    if (!recordByRoot.has(root)) recordByRoot.set(root, record);
  });

  const groupByRoot = new Map();
  const groups = [];
  parts.forEach((part, index) => {
    const root = find(index);
    let group = groupByRoot.get(root);
    if (!group) {
      const record = recordByRoot.get(root);
      group = record
        ? {
            id: `manual:${record.id}`,
            manual: true,
            manualId: record.id,
            title: record.title ?? undefined,
            artist: record.artist ?? undefined,
            songs: [],
            parts: [],
          }
        : { id: `automatic:${part.key}`, manual: false, songs: [], parts: [] };
      groupByRoot.set(root, group);
      groups.push(group);
    }
    group.parts.push(part);
    group.songs.push(...part.songs);
  });
  return groups;
}

function distinct(values) {
  return [...new Set(values)];
}

export function groupTitle(group) {
  return group.title
    ?? distinct(group.songs.map(song => song.title.trim())).join(" / ");
}

// Every different artist once: "Queen" and "QUEEN" are one artist, and
// the first spelling is the one shown.
export function distinctArtists(songs) {
  const seen = new Map();
  songs.forEach(song => {
    const key = normalizeSongText(song.artist);
    if (!seen.has(key)) seen.set(key, song.artist);
  });
  return [...seen.values()];
}

export function groupArtist(group) {
  return group.artist ?? distinctArtists(group.songs).join(" / ");
}

// Every spelling in the group, for search boxes: a group shown as
// "Don't Stop Believin'" is still found by typing "believing".
export function groupSearchText(group) {
  return distinct(
    group.songs.flatMap(song => [song.title.trim(), song.artist]),
  ).join(" · ");
}

/* ------------------------------------------------------------------ */
/*  Ungrouping                                                         */
/* ------------------------------------------------------------------ */

// The lines of a group the admin can take out one by one, for the
// Ungroup dialog. Returns { kind, record, lines: [{ key, songs, fixed }] }.
//   automatic group  one line per song number
//   manual group     one line per spelling (its automatic groups): two
//                    song numbers with the same title and artist always
//                    stay together. fixed: true marks a line that the
//                    saved group does not list (it came in through
//                    another group) and so cannot be taken out here.
export function ungroupChoices(group, grouping) {
  if (!group.manual) {
    return {
      kind: "automatic",
      record: null,
      lines: group.songs.map(song => ({ key: song.songNumber, songs: [song], fixed: false })),
    };
  }
  const record = (grouping?.groups ?? []).find(item => item.id === group.manualId) ?? null;
  const members = new Set(record?.songNumbers ?? []);
  return {
    kind: "manual",
    record,
    lines: group.parts.map(part => ({
      key: part.key,
      songs: part.songs,
      fixed: !part.songs.some(song => members.has(song.songNumber)),
    })),
  };
}

// What to save when the lines with these keys are taken out. Returns
// null when nothing is chosen, otherwise a change for
// applyGroupingChange() plus:
//   all      true when the whole group is undone. Leaving one line
//            behind counts as all: one song is not a group.
//   removed  the song numbers taken out
export function ungroupChange(choices, keys) {
  const chosen = new Set(keys);
  const open = choices.lines.filter(line => !line.fixed);
  const picked = open.filter(line => chosen.has(line.key));
  // A saved group none of whose songs are in the loaded data: nothing to
  // tick, but it can still be removed.
  if (choices.kind === "manual" && choices.record && open.length === 0) {
    return { type: "delete", id: choices.record.id, all: true, removed: [] };
  }
  if (picked.length === 0) return null;
  const all = open.length - picked.length < 2;
  const numbersOf = lines => lines.flatMap(line => line.songs.map(song => song.songNumber));

  if (choices.kind === "automatic") {
    const removed = numbersOf(all ? open : picked);
    return { type: "separate", songNumbers: removed, all, removed };
  }
  if (!choices.record) return null;
  const removed = numbersOf(picked);
  const gone = new Set(removed);
  const songNumbers = choices.record.songNumbers.filter(number => !gone.has(number));
  if (all || songNumbers.length < 2) {
    return { type: "delete", id: choices.record.id, all: true, removed: numbersOf(open) };
  }
  return {
    type: "save",
    id: choices.record.id,
    title: choices.record.title ?? "",
    artist: choices.record.artist ?? "",
    songNumbers,
    all: false,
    removed,
  };
}

/* ------------------------------------------------------------------ */
/*  Suggestions: groups that are probably the same song                */
/* ------------------------------------------------------------------ */

// Above this many different titles for one artist, the typo check
// (which compares every pair) is skipped for that artist.
const MAX_TITLES_FOR_TYPO_CHECK = 600;

// groups: from getSongGroups(). playsOf(songNumber) -> number.
// Returns suggestions, most played first within each kind:
//   [{ id, kind, groups: [group, ...], plays }]
// kind:
//   "spelling"  same title and artist once apostrophes, spaces,
//               punctuation and accents are ignored
//   "similar"   same artist, title differs by a typo or by a note in
//               brackets such as "(Karaoke Version)"
//   "artist"    same title, different artist (a cover or a revival,
//               or simply two songs that share a title)
// id is built from the titles and artists, not the song numbers
// ("artist:withoutyou|harrynilsson+mariahcarey"), so a dismissed
// suggestion stays dismissed when one more version arrives, and comes
// back when a new artist or spelling joins it.
export function findGroupSuggestions(groups, { playsOf = () => 0, dismissed = [] } = {}) {
  const hidden = new Set(dismissed);
  const entries = []; // one per group + title + artist spelling
  groups.forEach(group => {
    group.parts.forEach(part => {
      const song = part.songs[0];
      if (song.placeholder) return; // "Song #123": not a real title
      const title = looseKey(song.title);
      const artist = looseKey(song.artist);
      if (!title || !artist) return;
      entries.push({
        group,
        title,
        artist,
        exact: exactKey(song),
        base: looseKey(withoutBrackets(song.title)),
      });
    });
  });

  const groupPlays = new Map();
  const playsOfGroup = group => {
    if (!groupPlays.has(group)) {
      groupPlays.set(group, group.songs.reduce((sum, s) => sum + playsOf(s.songNumber), 0));
    }
    return groupPlays.get(group);
  };

  const suggestions = [];
  const seenMembers = new Set();
  function add(kind, signature, members) {
    const unique = distinct(members);
    if (unique.length < 2) return;
    const memberKey = unique.map(group => group.id).sort().join("\u0001");
    if (seenMembers.has(memberKey)) return; // already offered by a stricter kind
    seenMembers.add(memberKey);
    const id = `${kind}:${signature}`;
    if (hidden.has(id)) return;
    if (id.length > GROUPING_LIMITS.signature) return; // could not be dismissed
    suggestions.push({
      id,
      kind,
      groups: unique.sort((a, b) => playsOfGroup(b) - playsOfGroup(a)),
      plays: unique.reduce((sum, group) => sum + playsOfGroup(group), 0),
    });
  }

  function bucket(list, keyOf) {
    const map = new Map();
    list.forEach(entry => {
      const key = keyOf(entry);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(entry);
    });
    return map;
  }

  // 1. Same title + artist apart from punctuation / spacing / accents
  bucket(entries, e => `${e.title}|${e.artist}`).forEach((list, key) => {
    // Written exactly the same and still apart: an automatic group the
    // admin ungrouped. Don't offer it straight back.
    if (new Set(list.map(e => e.exact)).size === 1) return;
    add("spelling", key, list.map(e => e.group));
  });

  // 2. Same artist, nearly the same title
  bucket(entries, e => e.artist).forEach((list, artist) => {
    const byTitle = bucket(list, e => e.title);
    const titles = [...byTitle.keys()];
    if (titles.length < 2) return;
    const baseOf = new Map(list.map(e => [e.title, e.base]));
    const parent = titles.map((_, i) => i);
    const find = i => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    };
    const join = (a, b) => {
      a = find(a);
      b = find(b);
      if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
    };
    // Same title once the text in brackets is ignored
    const firstWithBase = new Map();
    titles.forEach((title, i) => {
      const base = baseOf.get(title);
      if (firstWithBase.has(base)) join(firstWithBase.get(base), i);
      else firstWithBase.set(base, i);
    });
    // A typo apart
    if (titles.length <= MAX_TITLES_FOR_TYPO_CHECK) {
      for (let i = 0; i < titles.length; i++) {
        for (let j = i + 1; j < titles.length; j++) {
          if (find(i) === find(j)) continue;
          if (isNearTitle(baseOf.get(titles[i]), baseOf.get(titles[j]))) join(i, j);
        }
      }
    }
    const clusters = new Map();
    titles.forEach((title, i) => {
      const root = find(i);
      if (!clusters.has(root)) clusters.set(root, []);
      clusters.get(root).push(title);
    });
    clusters.forEach(cluster => {
      if (cluster.length < 2) return;
      add(
        "similar",
        `${artist}|${[...cluster].sort().join("+")}`,
        cluster.flatMap(title => byTitle.get(title).map(e => e.group)),
      );
    });
  });

  // 3. Same title, different artist
  bucket(entries, e => e.title).forEach((list, title) => {
    const artists = distinct(list.map(e => e.artist));
    if (artists.length < 2) return;
    add("artist", `${title}|${artists.sort().join("+")}`, list.map(e => e.group));
  });

  const order = new Map(SUGGESTION_KINDS.map((kind, i) => [kind, i]));
  return suggestions.sort(
    (a, b) => order.get(a.kind) - order.get(b.kind) || b.plays - a.plays,
  );
}
