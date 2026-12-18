"use client";

import { Suspense, useMemo, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUpDown, Check, History, Info, Layers, TriangleAlert, X } from "lucide-react";
import {
  distinctArtists,
  exactKey,
  findGroupSuggestions,
  groupArtist,
  groupSearchText,
  groupTitle,
  looseKey,
  ungroupChoices,
} from "@/lib/admin/song-groups";
import { useAdminData } from "../_data-context";
import { describeEntry } from "../_grouping-history";
import { useCan } from "../_user-context";
import { Card, EmptyState, cn } from "../_shared";
import { TypeBadges, VersionsTag } from "../_songs";
import {
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  Checkbox,
  ConfirmDismissDialog,
  ConfirmGroupDialog,
  GroupDialog,
  Pager,
  SearchBox,
  SongLines,
  UngroupDialog,
  sendUngroupChange,
  usePaged,
} from "./_grouping-ui";
import {
  deleteSongGroup,
  dismissSuggestion,
  rejoinSongs,
  restoreSuggestions,
  saveSongGroup,
  separateSongs,
  undismissSuggestion,
} from "./actions";

/* ------------------------------------------------------------------ */
/*  Settings: song grouping                                            */
/*                                                                     */
/*  Songs with the same title and artist are grouped automatically.    */
/*  Here an admin joins the ones the automatic rule misses:            */
/*    Suggestions  likely matches found for them (apostrophes, spaces, */
/*                 typos, the same title by another artist). "Group    */
/*                 these" and "Not the same song" both ask first.      */
/*    All songs    tick any songs and group them; Ungroup on any row   */
/*                 that holds more than one song number                */
/*    Your groups  rename, take a song out, or ungroup; and the songs  */
/*                 taken out of an automatic group ("Group again")     */
/*    History      who grouped or ungrouped what, and when             */
/*                 (/admin/settings?tab=history opens it directly)     */
/*  The rules are in src/lib/admin/song-groups.js, saving in           */
/*  ./actions.js.                                                      */
/* ------------------------------------------------------------------ */

const KIND_INFO = {
  spelling: {
    label: "Spelling difference",
    tone: "bg-emerald-50 text-emerald-700",
    help: "Same title and artist once apostrophes, spaces and punctuation are ignored.",
  },
  similar: {
    label: "Similar title",
    tone: "bg-sky-50 text-sky-700",
    help: "Same artist, and the titles are almost the same.",
  },
  artist: {
    label: "Same title, different artist",
    tone: "bg-amber-50 text-amber-700",
    help: "Could be a cover or a revival, or two different songs that share a title. Untick any that are not the same song.",
  },
};

function distinct(values) {
  return [...new Set(values)];
}

function plural(count, word) {
  return `${count.toLocaleString()} ${word}${count === 1 ? "" : "s"}`;
}

// One line per row of the Songs page (an automatic or manual group)
function toRow(group, playsOf) {
  const numbers = group.songs.map(song => song.songNumber);
  const title = groupTitle(group);
  const artist = groupArtist(group);
  return {
    key: group.id,
    group,
    title,
    artist,
    songNumber: numbers.join(", "),
    types: group.songs.map(song => song.type),
    plays: numbers.reduce((sum, number) => sum + playsOf(number), 0),
    versions: numbers.length,
    search: [numbers.join(" "), title, artist, groupSearchText(group)]
      .join(" ")
      .toLowerCase(),
  };
}

// One line per spelling inside a group
function toPartLine(part, playsOf, memberNumbers) {
  const numbers = part.songs.map(song => song.songNumber);
  return {
    key: part.key,
    numbers,
    title: part.songs[0].title.trim(),
    artist: part.songs[0].artist,
    songNumber: numbers.join(", "),
    types: part.songs.map(song => song.type),
    plays: numbers.reduce((sum, number) => sum + playsOf(number), 0),
    // Only songs listed in the saved group can be taken out of it
    removable: !memberNumbers || numbers.some(number => memberNumbers.has(number)),
  };
}

// The songs of some rows, most played first
function songsByPlays(rows, playsOf) {
  return rows
    .flatMap(row => row.group.songs)
    .map(song => ({ song, plays: playsOf(song.songNumber) }))
    .sort((a, b) => b.plays - a.plays)
    .map(item => item.song);
}

// Of the spellings that only differ by punctuation or spacing from the
// most played one, the fullest: "Don't Stop Me Now" over "Dont Stop Me Now".
function bestSpelling(options) {
  const key = looseKey(options[0]);
  return options
    .filter(option => looseKey(option) === key)
    .reduce((best, option) => (option.length > best.length ? option : best));
}

// What a new group is shown as unless the admin changes it: the title
// of the most played version, and one artist when they are all the same.
// Joining onto an existing group keeps that group's name.
function defaultLabels(rows, grouping, playsOf) {
  const songs = songsByPlays(rows, playsOf);
  const titleOptions = distinct(songs.map(song => song.title.trim()));
  const artistOptions = distinctArtists(songs);
  const existing = rows.find(row => row.group.manual);
  const record = existing
    ? grouping.groups.find(item => item.id === existing.group.manualId)
    : null;
  const sameArtist = new Set(songs.map(song => looseKey(song.artist))).size === 1;
  return {
    titleOptions,
    artistOptions,
    initial: {
      title: record?.title ?? bestSpelling(titleOptions),
      artist: record ? record.artist ?? "" : sameArtist ? bestSpelling(artistOptions) : "",
      // What is shown when the artist is left empty
      everyArtist: distinctArtists(rows.flatMap(row => row.group.songs)).join(" / "),
    },
  };
}

// The save request that turns these rows into one group
function saveRequest(rows, grouping, labels) {
  const manualIds = distinct(
    rows.filter(row => row.group.manual).map(row => row.group.manualId),
  );
  const [id, ...absorb] = manualIds;
  // Keep the songs the group already has, even ones outside the loaded data
  const kept = id ? grouping.groups.find(item => item.id === id)?.songNumbers ?? [] : [];
  return {
    id,
    absorb,
    title: labels.title,
    artist: labels.artist,
    songNumbers: distinct([
      ...kept,
      ...rows.flatMap(row => row.group.songs.map(song => song.songNumber)),
    ]),
  };
}

/* ------------------------------------------------------------------ */
/*  Suggestions                                                        */
/* ------------------------------------------------------------------ */
function SuggestionCard({ suggestion, rows, labelsFor, locked, onGroup, onRename, onDismiss }) {
  const [excluded, setExcluded] = useState([]);
  const info = KIND_INFO[suggestion.kind];
  const chosen = rows.filter(row => !excluded.includes(row.key));
  const labels = chosen.length >= 2 ? labelsFor(chosen).initial : null;

  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <span className={cn("inline-flex rounded-md px-2 py-0.5 text-xs font-medium", info.tone)}>
            {info.label}
          </span>
          <p className="mt-1 text-sm text-neutral-500">{info.help}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            disabled={locked}
            onClick={() => onDismiss(suggestion)}
            className={BUTTON_SECONDARY}
          >
            Not the same song
          </button>
          <button
            type="button"
            disabled={locked || chosen.length < 2}
            onClick={() => onGroup(chosen, labels)}
            className={BUTTON_PRIMARY}
          >
            <Layers size={14} /> Group these
          </button>
        </div>
      </div>
      <SongLines
        lines={rows}
        checked={chosen.map(row => row.key)}
        disabled={locked}
        onToggle={key =>
          setExcluded(list =>
            list.includes(key) ? list.filter(item => item !== key) : [...list, key],
          )
        }
      />
      <p className="mt-2 text-xs text-neutral-500">
        {labels ? (
          <>
            Will be shown as{" "}
            <span className="font-medium text-neutral-700">{labels.title}</span>
            {" · "}
            {labels.artist || labels.everyArtist}
            {". "}
            <button
              type="button"
              disabled={locked}
              onClick={() => onRename(chosen)}
              className="font-medium text-neutral-700 underline underline-offset-2 hover:text-black"
            >
              Change the name
            </button>
          </>
        ) : (
          "Tick at least two songs to group them."
        )}
      </p>
    </Card>
  );
}

function SuggestionsTab({ suggestions, rowByKey, hiddenCount, labelsFor, locked, onGroup, onRename, onDismiss, onRestore }) {
  const [kind, setKind] = useState("all");
  const [query, setQuery] = useState("");
  const counts = useMemo(() => {
    const map = { all: suggestions.length, spelling: 0, similar: 0, artist: 0 };
    suggestions.forEach(item => (map[item.kind] += 1));
    return map;
  }, [suggestions]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return suggestions.filter(item => {
      if (kind !== "all" && item.kind !== kind) return false;
      if (!q) return true;
      return item.groups.some(group => rowByKey.get(group.id)?.search.includes(q));
    });
  }, [suggestions, kind, query, rowByKey]);
  const paged = usePaged(shown, 8);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {[["all", "All"], ...Object.entries(KIND_INFO).map(([key, info]) => [key, info.label])].map(
            ([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setKind(key);
                  paged.setPage(1);
                }}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium",
                  kind === key
                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/15 text-black"
                    : "border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50",
                )}
              >
                {label} <span className="tabular-nums text-neutral-400">{counts[key]}</span>
              </button>
            ),
          )}
        </div>
        <SearchBox
          value={query}
          onChange={value => {
            setQuery(value);
            paged.setPage(1);
          }}
          placeholder="Search suggestions…"
        />
      </div>

      {shown.length === 0 ? (
        <Card>
          <EmptyState
            icon={Check}
            title={suggestions.length === 0 ? "Nothing to suggest" : "No matching suggestions"}
            message={
              suggestions.length === 0
                ? "No songs look like the same song under a different spelling or artist. You can still group any songs by hand under All songs."
                : "Try another search or filter."
            }
          />
        </Card>
      ) : (
        paged.slice.map(suggestion => (
          <SuggestionCard
            key={suggestion.id}
            suggestion={suggestion}
            rows={suggestion.groups.map(group => rowByKey.get(group.id))}
            labelsFor={labelsFor}
            locked={locked}
            onGroup={onGroup}
            onRename={onRename}
            onDismiss={onDismiss}
          />
        ))
      )}
      <Pager {...paged} />

      {hiddenCount > 0 && (
        <p className="text-sm text-neutral-500">
          {plural(hiddenCount, "suggestion")} hidden as “not the same song”.{" "}
          <button
            type="button"
            disabled={locked}
            onClick={onRestore}
            className="font-medium text-neutral-700 underline underline-offset-2 hover:text-black"
          >
            Show {hiddenCount === 1 ? "it" : "them"} again
          </button>
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  All songs: tick any songs and group them                           */
/* ------------------------------------------------------------------ */
const SORTS = {
  title: (a, b) => a.title.localeCompare(b.title) || a.artist.localeCompare(b.artist),
  artist: (a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title),
  plays: (a, b) => a.plays - b.plays,
};

function AllSongsTab({ rows, selected, setSelected, locked, onGroup, onUngroup }) {
  const [query, setQuery] = useState("");
  // Titles A to Z by default: near-identical titles end up next to each other
  const [sort, setSort] = useState({ key: "title", dir: "asc" });

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? rows.filter(row => row.search.includes(q)) : [...rows];
    list.sort(SORTS[sort.key]);
    return sort.dir === "asc" ? list : list.reverse();
  }, [rows, query, sort]);
  const paged = usePaged(shown, 15);
  const chosen = rows.filter(row => selected.includes(row.key));

  function toggle(key) {
    setSelected(list =>
      list.includes(key) ? list.filter(item => item !== key) : [...list, key],
    );
  }
  function header(key, label, align) {
    return (
      <th className={cn("px-4 py-2.5 font-medium text-neutral-500", align === "right" && "text-right")}>
        <button
          type="button"
          onClick={() =>
            setSort(current =>
              current.key === key
                ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
                : { key, dir: key === "plays" ? "desc" : "asc" },
            )
          }
          className="inline-flex items-center gap-1 hover:text-neutral-800"
        >
          {label}
          <ArrowUpDown
            size={12}
            className={sort.key === key ? "text-[var(--brand-primary)]" : "text-neutral-300"}
          />
        </button>
      </th>
    );
  }

  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center gap-2">
        <SearchBox
          value={query}
          onChange={value => {
            setQuery(value);
            paged.setPage(1);
          }}
          placeholder="Search by number, title or artist…"
        />
        <span className="text-xs text-neutral-400">{plural(shown.length, "result")}</span>
      </div>

      {shown.length === 0 ? (
        <EmptyState title="No matching songs" message="Try another search." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-neutral-200">
          <table className="w-full min-w-[720px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50 text-left">
                <th className="w-10 px-4 py-2.5" />
                <th className="px-4 py-2.5 font-medium text-neutral-500">Song #</th>
                {header("title", "Song Title")}
                {header("artist", "Artist")}
                <th className="px-4 py-2.5 font-medium text-neutral-500">Type</th>
                {header("plays", "Plays", "right")}
                <th className="w-24 px-4 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {paged.slice.map(row => {
                const on = selected.includes(row.key);
                return (
                  <tr
                    key={row.key}
                    onClick={locked ? undefined : () => toggle(row.key)}
                    className={cn(
                      "cursor-pointer border-b border-neutral-100 last:border-0",
                      on ? "bg-[var(--brand-primary)]/10" : "hover:bg-neutral-50",
                    )}
                  >
                    <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>
                      <Checkbox
                        checked={on}
                        onChange={() => toggle(row.key)}
                        disabled={locked}
                        label={`Select ${row.title} by ${row.artist}`}
                      />
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-neutral-500">{row.songNumber}</td>
                    <td className="px-4 py-2.5 text-neutral-800">
                      <span className="inline-flex flex-wrap items-center gap-2">
                        {row.title}
                        <VersionsTag count={row.versions} />
                        {row.group.manual && (
                          <span className="rounded-full bg-neutral-900 px-2 py-0.5 text-[11px] font-medium text-white">
                            Grouped by hand
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-neutral-700">{row.artist}</td>
                    <td className="px-4 py-2.5">
                      <TypeBadges types={row.types} />
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-neutral-700">
                      {row.plays.toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-right" onClick={e => e.stopPropagation()}>
                      {row.versions > 1 && (
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() => onUngroup(row)}
                          title={
                            row.group.manual
                              ? "Undo this group"
                              : "Count each of these song numbers as its own song"
                          }
                          className="rounded-md border border-neutral-200 bg-white px-2 py-1 text-xs font-medium text-neutral-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Ungroup
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pager {...paged} />

      {chosen.length > 0 && (
        <div className="sticky bottom-3 mt-4 flex flex-col gap-3 rounded-xl border border-neutral-200 bg-white p-3 shadow-lg sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            <span className="mr-1 text-sm font-medium text-neutral-800">
              {chosen.length} selected
            </span>
            {chosen.map(row => (
              <span
                key={row.key}
                className="inline-flex max-w-full items-center gap-1 rounded-full bg-neutral-100 py-0.5 pl-2.5 pr-1 text-xs text-neutral-700"
              >
                <span className="truncate">
                  {row.title} · {row.artist}
                </span>
                <button
                  type="button"
                  aria-label={`Unselect ${row.title}`}
                  onClick={() => toggle(row.key)}
                  className="rounded-full p-0.5 text-neutral-400 hover:bg-neutral-200 hover:text-neutral-700"
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
          <div className="flex shrink-0 gap-2">
            <button type="button" onClick={() => setSelected([])} className={BUTTON_SECONDARY}>
              Clear
            </button>
            <button
              type="button"
              disabled={locked || chosen.length < 2}
              onClick={() => onGroup(chosen)}
              className={BUTTON_PRIMARY}
            >
              <Layers size={14} />
              {chosen.length < 2 ? "Pick one more" : `Group ${chosen.length} songs`}
            </button>
          </div>
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/*  Your groups                                                        */
/* ------------------------------------------------------------------ */
function SavedGroupsTab({ saved, apart, locked, onRename, onRemove, onUngroup, onRegroup }) {
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? saved.filter(item => item.search.includes(q)) : saved;
  }, [saved, query]);
  const apartShown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? apart.filter(item => item.search.includes(q)) : apart;
  }, [apart, query]);
  const paged = usePaged(shown, 8);
  const apartPaged = usePaged(apartShown, 10);

  if (saved.length === 0 && apart.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={Layers}
          title="Nothing changed by hand yet"
          message="Songs you group from Suggestions or All songs, and groups you ungroup, will be listed here."
        />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <SearchBox
        value={query}
        onChange={value => {
          setQuery(value);
          paged.setPage(1);
          apartPaged.setPage(1);
        }}
        placeholder="Search your groups…"
      />
      {shown.length === 0 && apartShown.length === 0 && (
        <Card>
          <EmptyState title="No matching groups" message="Try another search." />
        </Card>
      )}
      {paged.slice.map(item => (
        <Card key={item.record.id} className="p-4">
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h3 className="text-[15px] font-semibold text-neutral-900">{item.title}</h3>
              <p className="text-sm text-neutral-500">
                {item.artist} · {plural(item.versions, "version")} ·{" "}
                {plural(item.plays, "play")}
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                disabled={locked || !item.active}
                onClick={() => onRename(item)}
                className={BUTTON_SECONDARY}
              >
                Rename
              </button>
              <button
                type="button"
                disabled={locked}
                onClick={() => onUngroup(item)}
                className={BUTTON_SECONDARY}
              >
                Ungroup
              </button>
            </div>
          </div>
          <SongLines
            lines={item.lines}
            disabled={locked}
            onRemove={line => onRemove(item, line)}
          />
          {(item.missing > 0 || !item.active) && (
            <p className="mt-2 text-xs text-neutral-500">
              {item.missing > 0 &&
                `${plural(item.missing, "song number")} in this group ${item.missing === 1 ? "is" : "are"} not in the current data. `}
              {!item.active &&
                "Fewer than two of its songs are in the current data, so it has no effect right now."}
            </p>
          )}
        </Card>
      ))}
      <Pager {...paged} />

      {apartShown.length > 0 && (
        <Card className="p-4">
          <h3 className="text-[15px] font-semibold text-neutral-900">Ungrouped songs</h3>
          <p className="mb-3 text-sm text-neutral-500">
            Same title and artist, but you chose to count each song number
            on its own.
          </p>
          <div className="overflow-x-auto rounded-lg border border-neutral-200">
            <table className="w-full min-w-[600px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-left text-xs font-medium text-neutral-500">
                  <th className="px-3 py-2">Song #</th>
                  <th className="px-3 py-2">Song Title</th>
                  <th className="px-3 py-2">Artist</th>
                  <th className="px-3 py-2 text-right">Plays</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {apartPaged.slice.map(item => (
                  <tr key={item.key} className="border-b border-neutral-100 last:border-0">
                    <td className="px-3 py-2 tabular-nums text-neutral-500">
                      {item.numbers.join(", ")}
                    </td>
                    <td className="px-3 py-2 font-medium text-neutral-800">{item.title}</td>
                    <td className="px-3 py-2 text-neutral-700">{item.artist}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-neutral-700">
                      {item.plays.toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => onRegroup(item)}
                        className="rounded-md border border-neutral-200 bg-white px-2 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Group again
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager {...apartPaged} />
        </Card>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  History: every group and ungroup, newest first                     */
/* ------------------------------------------------------------------ */
const HISTORY_SONGS_SHOWN = 4;

function HistoryTab({ entries }) {
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? entries.filter(item => item.search.includes(q)) : entries;
  }, [entries, query]);
  const paged = usePaged(shown, 15);

  if (entries.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={History}
          title="No history yet"
          message="Every time songs are grouped or ungrouped, it is recorded here with who did it and when."
        />
      </Card>
    );
  }

  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center gap-2">
        <SearchBox
          value={query}
          onChange={value => {
            setQuery(value);
            paged.setPage(1);
          }}
          placeholder="Search by song, number or person…"
        />
        <span className="text-xs text-neutral-400">{plural(shown.length, "change")}</span>
      </div>
      {shown.length === 0 ? (
        <EmptyState title="No matching changes" message="Try another search." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-neutral-200">
          <table className="w-full min-w-[760px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50 text-left text-xs font-medium text-neutral-500">
                <th className="px-3 py-2">When</th>
                <th className="px-3 py-2">Who</th>
                <th className="px-3 py-2">What</th>
                <th className="px-3 py-2">Songs</th>
              </tr>
            </thead>
            <tbody>
              {paged.slice.map(item => (
                <tr key={item.id} className="border-b border-neutral-100 align-top last:border-0">
                  <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-neutral-500">
                    {item.when}
                  </td>
                  <td className="px-3 py-2.5 text-neutral-700" title={item.by ?? undefined}>
                    {item.who}
                  </td>
                  <td className="px-3 py-2.5 font-medium text-neutral-800">{item.text}</td>
                  <td className="px-3 py-2.5 text-neutral-600">
                    {item.songs.slice(0, HISTORY_SONGS_SHOWN).map(song => (
                      <p key={song.songNumber}>
                        <span className="tabular-nums text-neutral-400">{song.songNumber}</span>{" "}
                        {song.title
                          ? `${song.title} · ${song.artist}`
                          : "(no longer in the data)"}
                      </p>
                    ))}
                    {item.songs.length + item.more > HISTORY_SONGS_SHOWN && (
                      <p className="text-xs text-neutral-400">
                        and {item.songs.length + item.more - HISTORY_SONGS_SHOWN} more
                      </p>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager {...paged} />
      <p className="mt-3 text-xs text-neutral-400">
        The newest 200 changes are kept.
      </p>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */
const TABS = [
  ["suggestions", "Suggestions"],
  ["songs", "All songs"],
  ["groups", "Your groups"],
  ["history", "History"],
];

// ?tab=history (the link on the bell) opens that tab. The key makes the
// page start again on it even when Settings is already open.
function SettingsRoute() {
  const wanted = useSearchParams().get("tab");
  const tab = TABS.some(([key]) => key === wanted) ? wanted : "suggestions";
  return <SettingsContent key={tab} initialTab={tab} />;
}

export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <SettingsRoute />
    </Suspense>
  );
}

function SettingsContent({ initialTab }) {
  const {
    META,
    SONG_GROUPS,
    SONG_GROUPING,
    SONG_BY_NUMBER,
    PLAYS_BY_SONG,
    setSongGrouping,
  } = useAdminData();
  const canManage = useCan("manageSongGroups");
  const [pending, startTransition] = useTransition();
  const [tab, setTab] = useState(initialTab);
  const [notice, setNotice] = useState(null); // { tone, text, undo? }
  const [dialog, setDialog] = useState(null);
  // "Group these?" after the button on a suggestion: { chosen, labels }
  const [groupConfirm, setGroupConfirm] = useState(null);
  // "Not the same song?" after the other button: the suggestion
  const [dismissConfirm, setDismissConfirm] = useState(null);
  // The Ungroup dialog: { title, note?, choices, rowKey? }
  const [confirm, setConfirm] = useState(null);
  const [selected, setSelected] = useState([]); // row keys ticked under All songs
  const locked = pending || !canManage;

  const derived = useMemo(() => {
    const playsOf = number => PLAYS_BY_SONG.get(number)?.length ?? 0;
    const rows = SONG_GROUPS.map(group => toRow(group, playsOf));
    const rowByKey = new Map(rows.map(row => [row.key, row]));
    const suggestions = findGroupSuggestions(SONG_GROUPS, {
      playsOf,
      dismissed: SONG_GROUPING.dismissed,
    });

    const groupByManualId = new Map(
      SONG_GROUPS.filter(group => group.manual).map(group => [group.manualId, group]),
    );
    const saved = SONG_GROUPING.groups.map(record => {
      const members = new Set(record.songNumbers);
      const group = groupByManualId.get(record.id);
      const known = record.songNumbers
        .map(number => SONG_BY_NUMBER.get(number))
        .filter(Boolean);
      // Not in effect (fewer than two of its songs are loaded, or it was
      // joined onto another group): list the songs it names one by one.
      const lines = group
        ? group.parts.map(part => toPartLine(part, playsOf, members))
        : known.map(song => toPartLine({ key: song.songNumber, songs: [song] }, playsOf, members));
      const title = group ? groupTitle(group) : record.title ?? known[0]?.title ?? "Untitled group";
      const artist = group
        ? groupArtist(group)
        : record.artist ?? (distinctArtists(known).join(" / ") || "Unknown artist");
      return {
        record,
        group,
        active: Boolean(group),
        songs: group ? group.songs : known,
        row: group ? rowByKey.get(group.id) : null,
        lines,
        title,
        artist,
        plays: lines.reduce((sum, line) => sum + line.plays, 0),
        versions: lines.reduce((sum, line) => sum + line.numbers.length, 0),
        missing: record.songNumbers.length - known.length,
        search: [title, artist, record.songNumbers.join(" "), ...lines.flatMap(l => [l.title, l.artist])]
          .join(" ")
          .toLowerCase(),
      };
    });
    saved.reverse(); // newest first

    // Songs taken out of an automatic group, listed per title + artist
    const apartByKey = new Map();
    SONG_GROUPING.separated.forEach(number => {
      const song = SONG_BY_NUMBER.get(number);
      if (!song) return;
      const key = exactKey(song);
      if (!apartByKey.has(key)) {
        apartByKey.set(key, {
          key,
          title: song.title.trim(),
          artist: song.artist,
          numbers: [],
          plays: 0,
        });
      }
      const item = apartByKey.get(key);
      item.numbers.push(number);
      item.plays += playsOf(number);
    });
    const apart = [...apartByKey.values()].map(item => ({
      ...item,
      search: [item.title, item.artist, item.numbers.join(" ")].join(" ").toLowerCase(),
    }));
    const history = SONG_GROUPING.history
      .map(entry => describeEntry(entry, SONG_BY_NUMBER))
      .reverse(); // newest first
    return { playsOf, rows, rowByKey, suggestions, saved, apart, history };
  }, [SONG_GROUPS, SONG_GROUPING, SONG_BY_NUMBER, PLAYS_BY_SONG]);
  const { playsOf, rows, rowByKey, suggestions, saved, apart, history } = derived;

  const labelsFor = chosen => defaultLabels(chosen, SONG_GROUPING, playsOf);

  // Runs a save on the server, then shows the result on every page.
  // describe(result) -> { text, undo? } for the green confirmation.
  function perform(action, describe, after) {
    startTransition(async () => {
      let result;
      try {
        result = await action();
      } catch {
        result = { ok: false, error: "Could not reach the server. Try again." };
      }
      if (!result?.ok) {
        setNotice({ tone: "error", text: result?.error ?? "Could not save." });
        return;
      }
      setSongGrouping(result.grouping);
      setNotice({ tone: "ok", ...describe(result) });
      after?.();
    });
  }

  function group(chosen, labels, after) {
    const request = saveRequest(chosen, SONG_GROUPING, labels);
    perform(
      () => saveSongGroup(request),
      result => ({
        text: `Grouped ${plural(chosen.length, "song")} as “${labels.title}”.`,
        // Undo is only offered for a brand-new group: undoing a join onto
        // an existing group would delete that group as well.
        undo:
          !request.id && result.groupId
            ? () => deleteSongGroup(result.groupId)
            : undefined,
      }),
      after,
    );
  }

  function openGroupDialog(chosen, after) {
    const labels = labelsFor(chosen);
    setDialog({
      key: `new-${chosen.map(row => row.key).join("|")}`,
      heading: `Group ${plural(chosen.length, "song")}`,
      saveLabel: "Group songs",
      lines: chosen,
      ...labels,
      onSave: chosenLabels => {
        setDialog(null);
        group(chosen, chosenLabels, after);
      },
    });
  }

  function openRenameDialog(item) {
    const songs = songsByPlays([item.row], playsOf);
    setDialog({
      key: `edit-${item.record.id}`,
      heading: "Rename group",
      saveLabel: "Save",
      lines: item.lines,
      titleOptions: distinct(songs.map(song => song.title.trim())),
      artistOptions: distinctArtists(songs),
      initial: {
        title: item.record.title ?? item.title,
        artist: item.record.artist ?? "",
        everyArtist: distinctArtists(item.row.group.songs).join(" / "),
      },
      onSave: labels => {
        setDialog(null);
        perform(
          () =>
            saveSongGroup({
              id: item.record.id,
              songNumbers: item.record.songNumbers,
              ...labels,
            }),
          () => ({ text: `Renamed to “${labels.title}”.` }),
        );
      },
    });
  }

  function restoreRequest(record) {
    return {
      title: record.title ?? "",
      artist: record.artist ?? "",
      songNumbers: record.songNumbers,
    };
  }

  // Every Ungroup asks first (UngroupDialog), where the songs to take
  // out can be chosen, and can still be undone afterwards.
  // note: an extra line for the dialog, e.g. why removing a song ungroups.
  function ungroup(item, note) {
    setConfirm({
      title: item.title,
      note,
      choices: item.group
        ? ungroupChoices(item.group, SONG_GROUPING)
        : {
            // Not in effect right now: list the songs it names
            kind: "manual",
            record: item.record,
            lines: item.songs.map(song => ({ key: song.songNumber, songs: [song], fixed: false })),
          },
    });
  }

  // "Ungroup" on a row under All songs. A group made by hand is undone;
  // an automatic one is split, so each song number counts on its own.
  function ungroupRow(row) {
    setConfirm({
      title: row.title,
      choices: ungroupChoices(row.group, SONG_GROUPING),
      rowKey: row.key,
    });
  }

  // change: what the admin confirmed, from ungroupChange()
  function applyUngroup({ title, choices, rowKey }, change) {
    const count = plural(change.removed.length, "song number");
    const record = choices.record;
    const text = !change.all
      ? `Took ${count} out of “${title}”. The rest stay grouped.`
      : change.type === "separate"
        ? `Ungrouped “${title}”. Its ${count} now count as separate songs.`
        : `Ungrouped “${title}”.`;
    const undo =
      change.type === "separate"
        ? () => rejoinSongs(change.removed)
        : change.type === "delete"
          ? () => saveSongGroup(restoreRequest(record))
          : () => saveSongGroup({ id: record.id, ...restoreRequest(record) });
    perform(
      () => sendUngroupChange(change),
      () => ({ text, undo }),
      rowKey ? () => setSelected(list => list.filter(key => key !== rowKey)) : undefined,
    );
  }

  function regroup(item) {
    perform(
      () => rejoinSongs(item.numbers),
      () => ({
        text: `“${item.title}” is grouped automatically again.`,
        undo: () => separateSongs(item.numbers),
      }),
    );
  }

  function removeLine(item, line) {
    const gone = new Set(line.numbers);
    const songNumbers = item.record.songNumbers.filter(number => !gone.has(number));
    const remaining = item.lines.filter(other => other.key !== line.key && other.removable);
    // A group needs two different spellings to be worth keeping
    if (songNumbers.length < 2 || remaining.length < 2) {
      ungroup(item, `Removing “${line.title}” leaves only one song, so the group would be undone.`);
      return;
    }
    perform(
      () =>
        saveSongGroup({
          id: item.record.id,
          title: item.record.title ?? "",
          artist: item.record.artist ?? "",
          songNumbers,
        }),
      () => ({
        text: `Removed “${line.title}” from “${item.title}”.`,
        undo: () => saveSongGroup({ id: item.record.id, ...restoreRequest(item.record) }),
      }),
    );
  }

  function dismiss(suggestion) {
    perform(
      () => dismissSuggestion(suggestion.id),
      () => ({
        text: "Suggestion hidden. It won’t be offered again.",
        undo: () => undismissSuggestion(suggestion.id),
      }),
    );
  }

  const counts = {
    suggestions: suggestions.length,
    songs: rows.length,
    groups: saved.length + apart.length,
    history: history.length,
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-neutral-900">Song grouping</h2>
        <p className="max-w-3xl text-sm text-neutral-500">
          Songs with exactly the same title and artist are already counted as
          one song. Group the rest here: titles written a little differently
          (an apostrophe, an extra space, a typo) or the same song by another
          artist. A group is one row on the Dashboard and Songs pages, with
          its plays added together. Artist totals do not change. Any group
          can be undone with Ungroup, under All songs or Your groups. Every
          change is kept under History and shown on the bell to all admins.
        </p>
      </div>

      {META.source === "mock" && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
          <Info size={16} className="mt-0.5 shrink-0" />
          <p>
            You are looking at demo data. Groups made here are for trying
            things out: they are kept until the server restarts and never
            touch your real data.
          </p>
        </div>
      )}
      {!canManage && (
        <div className="flex items-start gap-2 rounded-lg border border-neutral-200 bg-white px-3 py-2.5 text-sm text-neutral-600">
          <Info size={16} className="mt-0.5 shrink-0" />
          <p>You can look, but only a Super Admin can change song groups.</p>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className={cn(
            "flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm",
            notice.tone === "error"
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800",
          )}
        >
          {notice.tone === "error" ? (
            <TriangleAlert size={16} className="mt-0.5 shrink-0" />
          ) : (
            <Check size={16} className="mt-0.5 shrink-0" />
          )}
          <p className="flex-1">
            {notice.text}{" "}
            {notice.undo && (
              <button
                type="button"
                disabled={locked}
                onClick={() => perform(notice.undo, () => ({ text: "Undone." }))}
                className="font-medium underline underline-offset-2"
              >
                Undo
              </button>
            )}
          </p>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss"
            className="rounded p-0.5 hover:bg-black/5"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <div className="flex gap-1 border-b border-neutral-200">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setTab(key);
              setNotice(null);
            }}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium",
              tab === key
                ? "border-[var(--brand-primary)] text-neutral-900"
                : "border-transparent text-neutral-500 hover:text-neutral-800",
            )}
          >
            {label}{" "}
            <span className="ml-0.5 rounded-full bg-neutral-100 px-1.5 py-0.5 text-[11px] tabular-nums text-neutral-500">
              {counts[key].toLocaleString()}
            </span>
          </button>
        ))}
      </div>

      {tab === "suggestions" && (
        <SuggestionsTab
          suggestions={suggestions}
          rowByKey={rowByKey}
          hiddenCount={SONG_GROUPING.dismissed.length}
          labelsFor={labelsFor}
          locked={locked}
          onGroup={(chosen, labels) => setGroupConfirm({ chosen, labels })}
          onRename={chosen => openGroupDialog(chosen)}
          onDismiss={setDismissConfirm}
          onRestore={() =>
            perform(restoreSuggestions, () => ({ text: "Hidden suggestions are back." }))
          }
        />
      )}
      {tab === "songs" && (
        <AllSongsTab
          rows={rows}
          selected={selected}
          setSelected={setSelected}
          locked={locked}
          onGroup={chosen => openGroupDialog(chosen, () => setSelected([]))}
          onUngroup={ungroupRow}
        />
      )}
      {tab === "groups" && (
        <SavedGroupsTab
          saved={saved}
          apart={apart}
          locked={locked}
          onRename={openRenameDialog}
          onRemove={removeLine}
          onUngroup={ungroup}
          onRegroup={regroup}
        />
      )}

      {tab === "history" && <HistoryTab entries={history} />}

      {groupConfirm && (
        <ConfirmGroupDialog
          lines={groupConfirm.chosen}
          title={groupConfirm.labels.title}
          artist={groupConfirm.labels.artist || groupConfirm.labels.everyArtist}
          busy={locked}
          onCancel={() => setGroupConfirm(null)}
          onRename={() => {
            setGroupConfirm(null);
            openGroupDialog(groupConfirm.chosen);
          }}
          onConfirm={() => {
            setGroupConfirm(null);
            group(groupConfirm.chosen, groupConfirm.labels);
          }}
        />
      )}

      {dismissConfirm && (
        <ConfirmDismissDialog
          lines={dismissConfirm.groups.map(item => rowByKey.get(item.id))}
          busy={locked}
          onCancel={() => setDismissConfirm(null)}
          onConfirm={() => {
            setDismissConfirm(null);
            dismiss(dismissConfirm);
          }}
        />
      )}

      {confirm && (
        <UngroupDialog
          title={confirm.title}
          note={confirm.note}
          choices={confirm.choices}
          busy={locked}
          onCancel={() => setConfirm(null)}
          onConfirm={change => {
            setConfirm(null);
            applyUngroup(confirm, change);
          }}
        />
      )}

      {dialog && (
        <GroupDialog
          key={dialog.key}
          heading={dialog.heading}
          saveLabel={dialog.saveLabel}
          lines={dialog.lines}
          initial={dialog.initial}
          titleOptions={dialog.titleOptions}
          artistOptions={dialog.artistOptions}
          busy={locked}
          onCancel={() => setDialog(null)}
          onSave={dialog.onSave}
        />
      )}
    </div>
  );
}
