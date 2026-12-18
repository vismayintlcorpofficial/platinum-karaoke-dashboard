"use client";

import { useSyncExternalStore } from "react";
import { fmtDateFull, fmtTime } from "@/lib/admin/dates";

/* ------------------------------------------------------------------ */
/*  Song grouping history: who grouped or ungrouped what, and when.    */
/*  Entries are saved by the server with every change (shape and       */
/*  actions: src/lib/admin/song-groups.js) and reach every page as     */
/*  useAdminData().SONG_GROUPING.history, oldest first.                */
/*                                                                     */
/*  Used by the bell in the header (newest few, with an unread dot)    */
/*  and by the History tab of the Settings page (all of them).         */
/* ------------------------------------------------------------------ */

function plural(count, word) {
  return `${count.toLocaleString()} ${word}${count === 1 ? "" : "s"}`;
}

// An entry ready to show:
//   text   "Grouped 3 songs as “Without You”"
//   songs  [{ songNumber, title, artist }] it was about (title / artist
//          are null for a song that is no longer in the data)
//   who    "Ian Reyes" (the name, else the email)
//   when   "17 Dec 2026, 3:42 PM"
export function describeEntry(entry, SONG_BY_NUMBER) {
  const songs = entry.songNumbers.map(songNumber => {
    const song = SONG_BY_NUMBER.get(songNumber);
    return {
      songNumber,
      title: song?.title.trim() ?? null,
      artist: song?.artist ?? null,
    };
  });
  const count = entry.count ?? songs.length;
  const title =
    entry.title ?? songs.find(song => song.title)?.title ?? `song #${entry.songNumbers[0]}`;
  const named = `“${title}”`;
  let text;
  switch (entry.action) {
    case "grouped":
      text = `Grouped ${plural(count, "song")} as ${named}`;
      break;
    case "added":
      text = `Added ${plural(count, "song")} to ${named}`;
      break;
    case "removed":
      text = `Took ${plural(count, "song")} out of ${named}`;
      break;
    case "renamed":
      text =
        entry.previousTitle && entry.previousTitle !== entry.title
          ? `Renamed “${entry.previousTitle}” to ${named}`
          : `Changed the artist shown for ${named}`;
      break;
    case "ungrouped":
      text = `Ungrouped ${named}`;
      break;
    case "separated":
      text = `Ungrouped ${plural(count, "version")} of ${named}`;
      break;
    case "rejoined":
      text = `Grouped ${plural(count, "version")} of ${named} again`;
      break;
    default:
      text = `Changed ${named}`;
  }
  const at = new Date(entry.at);
  return {
    id: entry.id,
    action: entry.action,
    text,
    songs,
    more: Math.max(0, count - songs.length),
    who: entry.name ?? entry.by ?? "Someone",
    by: entry.by,
    at,
    when: `${fmtDateFull(at)}, ${fmtTime(at)}`,
    search: [text, entry.name, entry.by, ...songs.flatMap(s => [s.songNumber, s.title, s.artist])]
      .filter(Boolean)
      .join(" ")
      .toLowerCase(),
  };
}

// "just now", "5 min ago", "3 hours ago", "2 days ago", then the date.
// now: a time taken in an event handler (e.g. when the bell is opened),
// so rendering stays the same every time.
export function timeAgo(at, now) {
  const minutes = Math.floor((now - at.getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  return fmtDateFull(at);
}

/* ------------------------------------------------------------------ */
/*  Which entries this person has already seen. Kept in this browser   */
/*  (localStorage), per account: the time of the newest entry that     */
/*  was on the bell when it was last opened.                           */
/* ------------------------------------------------------------------ */
const listeners = new Set();

function seenKey(email) {
  return `platinum-link:grouping-seen:${email ?? ""}`;
}

function subscribe(listener) {
  listeners.add(listener);
  window.addEventListener("storage", listener); // another tab opened the bell
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function readSeen(email) {
  try {
    return window.localStorage.getItem(seenKey(email)) ?? "";
  } catch {
    return ""; // storage blocked: everything counts as new
  }
}

// Returns [seenUntil, markSeen]. seenUntil: ISO time, "" when the bell
// was never opened here. markSeen(iso) remembers a newer time.
export function useSeenUntil(email) {
  const seenUntil = useSyncExternalStore(
    subscribe,
    () => readSeen(email),
    () => "", // on the server
  );
  function markSeen(iso) {
    if (!iso || iso <= seenUntil) return;
    try {
      window.localStorage.setItem(seenKey(email), iso);
    } catch {
      // storage blocked: the dot simply stays
    }
    listeners.forEach(listener => listener());
  }
  return [seenUntil, markSeen];
}
