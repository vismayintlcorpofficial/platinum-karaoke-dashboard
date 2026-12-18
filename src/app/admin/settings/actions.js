"use server";

import { cookies } from "next/headers";
import { can } from "@/lib/auth/roles";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth/session";
import { changeSongGrouping, loadSongGrouping } from "@/lib/admin/grouping-store";

/* ------------------------------------------------------------------ */
/*  Saves song groups made on the Settings page.                       */
/*                                                                     */
/*  Server Actions can be called by anyone who can reach the site, not */
/*  only from the page, so each one checks the session and the role    */
/*  itself. The checks on what is saved are in                         */
/*  src/lib/admin/song-groups.js (applyGroupingChange).                */
/*                                                                     */
/*  Each action answers { ok: true, grouping } with the new settings   */
/*  (plus groupId after saving a group), or { ok: false, error } with  */
/*  a message to show.                                                 */
/* ------------------------------------------------------------------ */

async function change(request) {
  const cookieStore = await cookies();
  const session = await verifySessionToken(cookieStore.get(SESSION_COOKIE)?.value);
  if (!session) {
    return { ok: false, error: "Your session has ended. Sign in again." };
  }
  if (!can(session.role, "manageSongGroups")) {
    return { ok: false, error: "Your role can't change song groups." };
  }
  try {
    const result = await changeSongGrouping(request, {
      by: session.email,
      name: session.name,
    });
    if (result.error) return { ok: false, error: result.error };
    return { ok: true, grouping: result.grouping, groupId: result.group?.id };
  } catch (err) {
    console.error(`[song groups] ${err.message}`);
    return { ok: false, error: "Could not save. Check the server log and try again." };
  }
}

// The song groups as they are now. Every signed-in role may read them:
// the admin shell asks once a minute, so a change made by someone else
// shows up (regrouped numbers, and a notification on the bell) without
// reloading the page.
export async function fetchSongGrouping() {
  const cookieStore = await cookies();
  const session = await verifySessionToken(cookieStore.get(SESSION_COOKIE)?.value);
  if (!session) return { ok: false, error: "Your session has ended. Sign in again." };
  return { ok: true, grouping: await loadSongGrouping() };
}

// Only plain values reach change(): never pass an object from the browser
// straight through.
function text(value) {
  return typeof value === "string" ? value : "";
}
function list(value) {
  return Array.isArray(value) ? value.filter(item => typeof item === "string") : [];
}

// input: { id?, title, artist, songNumbers, absorb? }
//   id      change this group; leave out to create one
//   absorb  ids of other groups to merge into it
export async function saveSongGroup(input) {
  return change({
    type: "save",
    id: text(input?.id) || undefined,
    title: text(input?.title),
    artist: text(input?.artist),
    songNumbers: list(input?.songNumbers),
    absorb: list(input?.absorb),
  });
}

export async function deleteSongGroup(id) {
  return change({ type: "delete", id: text(id) });
}

// Ungroup an automatic group: these song numbers each count on their own
export async function separateSongs(songNumbers) {
  return change({ type: "separate", songNumbers: list(songNumbers) });
}

// Undo of separateSongs: group them automatically again
export async function rejoinSongs(songNumbers) {
  return change({ type: "rejoin", songNumbers: list(songNumbers) });
}

// "Not the same song": stop suggesting this set of songs
export async function dismissSuggestion(signature) {
  return change({ type: "dismiss", signature: text(signature) });
}

export async function undismissSuggestion(signature) {
  return change({ type: "undismiss", signature: text(signature) });
}

export async function restoreSuggestions() {
  return change({ type: "restore" });
}
