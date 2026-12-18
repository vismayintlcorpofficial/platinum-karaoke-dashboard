"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, EyeOff, Layers, Search, X } from "lucide-react";
import { cn } from "../_shared";
import { ungroupChange } from "@/lib/admin/song-groups";
import { TypeBadges } from "../_songs";
import { deleteSongGroup, saveSongGroup, separateSongs } from "./actions";

/* ------------------------------------------------------------------ */
/*  Small building blocks for the Settings page (song grouping).       */
/* ------------------------------------------------------------------ */

export const BUTTON_PRIMARY =
  "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-3 py-1.5 text-sm font-medium text-black hover:bg-[#d19f1f] disabled:cursor-not-allowed disabled:opacity-50";
export const BUTTON_SECONDARY =
  "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-sm font-medium text-neutral-700 shadow-sm hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50";
const CHECKBOX = "h-4 w-4 cursor-pointer accent-[var(--brand-primary)]";

// Escape closes a dialog wherever the focus is (a click on a table row
// inside the dialog moves it to the page).
function useEscape(onEscape) {
  useEffect(() => {
    const onKey = event => {
      if (event.key === "Escape") onEscape();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onEscape]);
}

export function Checkbox({ checked, onChange, label, disabled }) {
  return (
    <input
      type="checkbox"
      checked={checked}
      onChange={onChange}
      disabled={disabled}
      aria-label={label}
      className={CHECKBOX}
    />
  );
}

export function SearchBox({ value, onChange, placeholder }) {
  return (
    <div className="relative w-full max-w-xs">
      <Search
        size={15}
        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400"
      />
      <input
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-lg border border-neutral-200 bg-white py-1.5 pl-8 pr-3 text-sm placeholder:text-neutral-400 focus:border-[var(--brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/20"
      />
    </div>
  );
}

// Splits a list into pages. `page` is clamped, so the list can shrink
// (a search, a group saved) without leaving an empty page behind.
export function usePaged(items, size) {
  const [wanted, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const page = Math.min(wanted, pages);
  return {
    page,
    pages,
    setPage,
    slice: items.slice((page - 1) * size, page * size),
  };
}

export function Pager({ page, pages, setPage }) {
  if (pages <= 1) return null;
  return (
    <div className="mt-3 flex items-center gap-3 text-sm text-neutral-500">
      <span>
        Page {page} of {pages}
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label="Previous page"
          disabled={page === 1}
          onClick={() => setPage(page - 1)}
          className="rounded-md p-1.5 hover:bg-neutral-100 disabled:opacity-30"
        >
          <ChevronLeft size={15} />
        </button>
        <button
          type="button"
          aria-label="Next page"
          disabled={page === pages}
          onClick={() => setPage(page + 1)}
          className="rounded-md p-1.5 hover:bg-neutral-100 disabled:opacity-30"
        >
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  A short table of songs inside a suggestion or a group.             */
/*  lines: [{ key, songNumber, title, artist, types, plays }]          */
/*  checked / onToggle   adds a tick box per line                      */
/*  onRemove(line)       adds a "Remove" button per line; a line with  */
/*                       removable: false gets none                    */
/* ------------------------------------------------------------------ */
export function SongLines({ lines, checked, onToggle, onRemove, disabled }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-neutral-200">
      {/* Fixed column widths so the tables of every card line up */}
      <table className="w-full min-w-[600px] table-fixed border-collapse text-sm">
        <colgroup>
          {onToggle && <col className="w-10" />}
          <col className="w-[17%]" />
          <col />
          <col className="w-[24%]" />
          <col className="w-[14%]" />
          <col className="w-[9%]" />
          {onRemove && <col className="w-20" />}
        </colgroup>
        <thead>
          <tr className="border-b border-neutral-200 bg-neutral-50 text-left text-xs font-medium text-neutral-500">
            {onToggle && <th className="px-3 py-2" />}
            <th className="px-3 py-2">Song #</th>
            <th className="px-3 py-2">Listed as</th>
            <th className="px-3 py-2">Artist</th>
            <th className="px-3 py-2">Type</th>
            <th className="px-3 py-2 text-right">Plays</th>
            {onRemove && <th className="px-3 py-2" />}
          </tr>
        </thead>
        <tbody>
          {lines.map(line => (
            <tr key={line.key} className="border-b border-neutral-100 last:border-0">
              {onToggle && (
                <td className="px-3 py-2">
                  <Checkbox
                    checked={checked.includes(line.key)}
                    onChange={() => onToggle(line.key)}
                    disabled={disabled}
                    label={`Include ${line.title} by ${line.artist}`}
                  />
                </td>
              )}
              <td className="px-3 py-2 tabular-nums text-neutral-500">
                {line.songNumber}
              </td>
              {/* whitespace-pre-wrap: an extra space in a title stays visible */}
              <td className="whitespace-pre-wrap px-3 py-2 font-medium text-neutral-800">
                {line.title}
              </td>
              <td className="whitespace-pre-wrap px-3 py-2 text-neutral-700">
                {line.artist}
              </td>
              <td className="px-3 py-2">
                <TypeBadges types={line.types} />
              </td>
              <td className="px-3 py-2 text-right tabular-nums text-neutral-700">
                {line.plays.toLocaleString()}
              </td>
              {onRemove && (
                <td className="px-3 py-2 text-right">
                  {line.removable !== false && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onRemove(line)}
                      className="text-xs font-medium text-neutral-500 hover:text-rose-600 disabled:opacity-50"
                    >
                      Remove
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Dialog: what the group is shown as on every page.                  */
/*  Give it a `key` when opening so it starts from `initial`.          */
/* ------------------------------------------------------------------ */
function LabelField({ id, label, hint, value, onChange, options, placeholder, autoFocus }) {
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-neutral-800">
        {label}
      </label>
      <input
        id={id}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        maxLength={200}
        autoFocus={autoFocus}
        className="mt-1 w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm placeholder:text-neutral-400 focus:border-[var(--brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/20"
      />
      {options.length > 1 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {options.map(option => (
            <button
              key={option}
              type="button"
              onClick={() => onChange(option)}
              className={cn(
                "whitespace-pre-wrap rounded-full border px-2.5 py-0.5 text-left text-xs",
                option === value
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/15 text-black"
                  : "border-neutral-200 text-neutral-600 hover:bg-neutral-50",
              )}
            >
              {option}
            </button>
          ))}
        </div>
      )}
      {hint && <p className="mt-1.5 text-xs text-neutral-500">{hint}</p>}
    </div>
  );
}

export function GroupDialog({
  heading,
  saveLabel,
  lines,
  initial,
  titleOptions,
  artistOptions,
  busy,
  onCancel,
  onSave,
}) {
  const [title, setTitle] = useState(initial.title);
  const [artist, setArtist] = useState(initial.artist);
  useEscape(onCancel);
  // What the group shows when the artist is left empty
  const everyArtist = initial.everyArtist ?? artistOptions.join(" / ");

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 cursor-default bg-neutral-900/40"
        onClick={onCancel}
      />
      <form
        role="dialog"
        aria-modal="true"
        aria-label={heading}
        onSubmit={e => {
          e.preventDefault();
          if (title.trim()) onSave({ title: title.trim(), artist: artist.trim() });
        }}
        className="relative flex max-h-[92vh] w-full max-w-2xl flex-col rounded-t-xl bg-white shadow-xl sm:rounded-xl"
      >
        <div className="flex items-center justify-between border-b border-neutral-100 px-5 py-3.5">
          <h3 className="text-[15px] font-semibold text-neutral-900">{heading}</h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"
          >
            <X size={17} />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-5 py-4">
          <LabelField
            id="group-title"
            label="Show as"
            hint="The title used on the Dashboard and Songs pages. The songs keep their own titles."
            value={title}
            onChange={setTitle}
            options={titleOptions}
            autoFocus
          />
          <LabelField
            id="group-artist"
            label="Artist"
            hint={
              artistOptions.length > 1
                ? "Leave empty to list every artist."
                : undefined
            }
            value={artist}
            onChange={setArtist}
            options={artistOptions}
            placeholder={everyArtist}
          />
          <div>
            <p className="mb-1.5 text-sm font-medium text-neutral-800">
              Songs in this group
            </p>
            <SongLines lines={lines} />
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-neutral-100 px-5 py-3.5">
          <button type="button" onClick={onCancel} className={BUTTON_SECONDARY}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !title.trim()}
            className={BUTTON_PRIMARY}
          >
            {saveLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  "Are you sure?" dialogs for the two buttons on a suggestion, so    */
/*  nothing is grouped or hidden by accident. Both list the songs.     */
/*  Cancel has the focus, so pressing Enter by accident changes        */
/*  nothing; Escape and a click outside also cancel.                   */
/*  They look different on purpose, so one is not taken for the other: */
/*  grouping is yellow with the layers icon (like "Group these"),      */
/*  "Not the same song" is dark grey with the hidden icon.             */
/*  lines: as for SongLines.                                           */
/* ------------------------------------------------------------------ */
const BUTTON_DARK =
  "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-neutral-800 px-3 py-1.5 text-sm font-medium text-white hover:bg-black disabled:cursor-not-allowed disabled:opacity-50";

// icon: a lucide icon shown beside the heading; iconTone: its colours
function ConfirmFrame({ heading, icon: Icon, iconTone, lines, note, confirm, onCancel, children }) {
  useEscape(onCancel);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="Cancel"
        tabIndex={-1}
        className="absolute inset-0 cursor-default bg-neutral-900/40"
        onClick={onCancel}
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={heading}
        className="relative flex max-h-[92vh] w-full max-w-2xl flex-col rounded-t-xl bg-white p-5 shadow-xl sm:rounded-xl"
      >
        <div className="flex items-center gap-2.5">
          <span
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
              iconTone,
            )}
          >
            <Icon size={16} />
          </span>
          <h3 className="text-[15px] font-semibold text-neutral-900">{heading}</h3>
        </div>
        <div className="mt-3 space-y-2 text-sm text-neutral-600">{children}</div>
        <div className="mt-3 min-h-0 overflow-auto">
          <SongLines lines={lines} />
        </div>
        <p className="mt-2 text-xs text-neutral-500">{note}</p>
        <div className="mt-5 flex shrink-0 justify-end gap-2">
          <button type="button" autoFocus onClick={onCancel} className={BUTTON_SECONDARY}>
            Cancel
          </button>
          {confirm}
        </div>
      </div>
    </div>
  );
}

function songCount(lines) {
  return `${lines.length} song${lines.length === 1 ? "" : "s"}`;
}

// After "Group these". title / artist: the name the group will be shown
// as; onRename opens the naming dialog instead.
export function ConfirmGroupDialog({
  lines,
  title,
  artist,
  busy,
  onCancel,
  onRename,
  onConfirm,
}) {
  const count = songCount(lines);
  return (
    <ConfirmFrame
      heading={`Group these ${count}?`}
      icon={Layers}
      iconTone="bg-[var(--brand-primary)]/20 text-black"
      lines={lines}
      note="You can undo this afterwards with Ungroup, under Your groups."
      onCancel={onCancel}
      confirm={
        <button type="button" disabled={busy} onClick={onConfirm} className={BUTTON_PRIMARY}>
          <Layers size={14} /> Group {count}
        </button>
      }
    >
      <p>
        They will count as one song on the Dashboard and Songs pages, with
        their plays added together. Check that they really are the same song.
      </p>
      <p>
        Shown as <span className="font-medium text-neutral-900">{title}</span>
        {" · "}
        {artist}.{" "}
        <button
          type="button"
          onClick={onRename}
          className="font-medium text-neutral-700 underline underline-offset-2 hover:text-black"
        >
          Change the name
        </button>
      </p>
    </ConfirmFrame>
  );
}

// After "Not the same song": the suggestion is hidden, nothing is grouped.
export function ConfirmDismissDialog({ lines, busy, onCancel, onConfirm }) {
  return (
    <ConfirmFrame
      heading={`Mark these ${songCount(lines)} as not the same song?`}
      icon={EyeOff}
      iconTone="bg-neutral-100 text-neutral-600"
      lines={lines}
      note="You can bring hidden suggestions back at the bottom of the Suggestions tab."
      onCancel={onCancel}
      confirm={
        <button type="button" disabled={busy} onClick={onConfirm} className={BUTTON_DARK}>
          <EyeOff size={14} /> Not the same song
        </button>
      }
    >
      <p>
        They stay separate songs, and this suggestion is hidden so it is not
        offered again. Nothing is grouped or changed.
      </p>
    </ConfirmFrame>
  );
}

/* ------------------------------------------------------------------ */
/*  Dialog shown after every "Ungroup" click, so nothing is undone by  */
/*  accident. It lists the songs with title and artist. With three or  */
/*  more, each has a tick box, all unticked to start with: only the    */
/*  ticked ones are taken out and the rest stay grouped.               */
/*  Cancel has the focus, so pressing Enter by accident changes        */
/*  nothing; Escape and a click outside also cancel.                   */
/*                                                                     */
/*  choices: from ungroupChoices() in src/lib/admin/song-groups.js     */
/*  onConfirm(change): change is from ungroupChange(); hand it to      */
/*  sendUngroupChange() to save it.                                    */
/* ------------------------------------------------------------------ */

// Saves a change made by ungroupChange(). Resolves like every action in
// ./actions.js: { ok: true, grouping } or { ok: false, error }.
export function sendUngroupChange(change) {
  if (change.type === "separate") return separateSongs(change.songNumbers);
  if (change.type === "delete") return deleteSongGroup(change.id);
  return saveSongGroup({
    id: change.id,
    title: change.title,
    artist: change.artist,
    songNumbers: change.songNumbers,
  });
}

function distinctText(values) {
  return [...new Set(values)].join(" / ");
}

export function UngroupDialog({ title, note, choices, busy, onCancel, onConfirm }) {
  const open = choices.lines.filter(line => !line.fixed);
  const canPick = open.length >= 3;
  // With tick boxes nothing is ticked to start with, so nothing is taken
  // out that the admin did not choose. Two songs: no boxes, it is both.
  const [picked, setPicked] = useState(() =>
    canPick ? [] : open.map(line => line.key),
  );
  useEscape(onCancel);
  const change = ungroupChange(choices, picked);
  const automatic = choices.kind === "automatic";
  const staying = open.length - picked.length;

  function toggle(key) {
    setPicked(list =>
      list.includes(key) ? list.filter(item => item !== key) : [...list, key],
    );
  }

  let outcome = null;
  if (canPick) {
    if (!change) outcome = "Nothing ticked yet. Tick the songs to take out.";
    else if (change.all && staying === 1)
      outcome = `All ${open.length} will be ungrouped: one song cannot stay grouped on its own.`;
    else if (change.all) outcome = `All ${open.length} will be ungrouped.`;
    else outcome = `${picked.length} will be taken out. ${staying} stay grouped.`;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="Cancel"
        tabIndex={-1}
        className="absolute inset-0 cursor-default bg-neutral-900/40"
        onClick={onCancel}
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={`Ungroup ${title}?`}
        className="relative flex max-h-[92vh] w-full max-w-xl flex-col rounded-t-xl bg-white p-5 shadow-xl sm:rounded-xl"
      >
        <h3 className="text-[15px] font-semibold text-neutral-900">
          Ungroup “{title}”?
        </h3>
        <div className="mt-2 space-y-2 text-sm text-neutral-600">
          {note && <p>{note}</p>}
          <p>
            {canPick
              ? "Tick the songs to take out of the group. The rest stay grouped. "
              : null}
            {automatic
              ? "Each song taken out counts as a separate song on the Dashboard and Songs pages. You can put them back under Settings, Your groups, with Group again."
              : "Songs taken out go back to how they were before they were grouped, and are counted separately again."}
          </p>
        </div>

        <div
          className={cn(
            "mt-3 min-h-0 overflow-auto rounded-lg border border-neutral-200",
            choices.lines.length === 0 && "hidden",
          )}
        >
          <table className="w-full border-collapse text-sm">
            <thead className="sticky top-0">
              <tr className="border-b border-neutral-200 bg-neutral-50 text-left text-xs font-medium text-neutral-500">
                {canPick && (
                  <th className="w-9 px-3 py-2">
                    <Checkbox
                      checked={picked.length === open.length}
                      onChange={() =>
                        setPicked(picked.length === open.length ? [] : open.map(l => l.key))
                      }
                      label="Tick or untick every song"
                    />
                  </th>
                )}
                <th className="px-3 py-2">Song #</th>
                <th className="px-3 py-2">Song Title</th>
                <th className="px-3 py-2">Artist</th>
                <th className="px-3 py-2">Type</th>
              </tr>
            </thead>
            <tbody>
              {choices.lines.map(line => {
                const lineTitle = distinctText(line.songs.map(song => song.title.trim()));
                const lineArtist = distinctText(line.songs.map(song => song.artist));
                const on = picked.includes(line.key);
                return (
                  <tr
                    key={line.key}
                    onClick={canPick && !line.fixed ? () => toggle(line.key) : undefined}
                    className={cn(
                      "border-b border-neutral-100 last:border-0",
                      canPick && !line.fixed && "cursor-pointer",
                      canPick && !on && "bg-neutral-50 text-neutral-400",
                    )}
                  >
                    {canPick && (
                      <td className="px-3 py-2" onClick={e => e.stopPropagation()}>
                        {!line.fixed && (
                          <Checkbox
                            checked={on}
                            onChange={() => toggle(line.key)}
                            label={`Take out ${lineTitle} by ${lineArtist}`}
                          />
                        )}
                      </td>
                    )}
                    <td className="px-3 py-2 tabular-nums text-neutral-500">
                      {line.songs.map(song => song.songNumber).join(", ")}
                    </td>
                    <td className="whitespace-pre-wrap px-3 py-2 font-medium text-neutral-800">
                      {lineTitle}
                    </td>
                    <td className="whitespace-pre-wrap px-3 py-2 text-neutral-700">
                      {lineArtist}
                    </td>
                    <td className="px-3 py-2">
                      <TypeBadges types={line.songs.map(song => song.type)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {outcome && (
          <p role="status" className="mt-2 text-sm font-medium text-neutral-700">
            {outcome}
          </p>
        )}

        <div className="mt-5 flex shrink-0 justify-end gap-2">
          <button type="button" autoFocus onClick={onCancel} className={BUTTON_SECONDARY}>
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || !change}
            onClick={() => onConfirm(change)}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {!canPick || !change
              ? "Ungroup"
              : change.all
                ? `Ungroup all ${open.length}`
                : `Take out ${picked.length}`}
          </button>
        </div>
      </div>
    </div>
  );
}
