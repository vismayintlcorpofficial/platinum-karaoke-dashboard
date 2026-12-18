/* ------------------------------------------------------------------ */
/*  Reads and saves the song groups made on the Settings page.         */
/*  SERVER ONLY.                                                       */
/*                                                                     */
/*  live  kept in the store (song-groups.json in DATA_DIR)             */
/*  mock  kept in memory only, like the rest of the demo data: groups  */
/*        made while trying the demo are gone after a restart and      */
/*        never mix with groups made for the real catalogue            */
/* ------------------------------------------------------------------ */
import { getSongGrouping, updateSongGrouping } from "@/lib/store";
import { getDataSource } from "./source";
import { applyGroupingChange, emptyGrouping, sanitizeGrouping } from "./song-groups";

function mockState() {
  // On globalThis so `next dev` hot reloads keep it
  if (!globalThis.__platinumMockGrouping) {
    globalThis.__platinumMockGrouping = { grouping: emptyGrouping() };
  }
  return globalThis.__platinumMockGrouping;
}

// Never throws: a page still loads (ungrouped) if the file is damaged.
export async function loadSongGrouping() {
  // sanitize: the in-memory copy can predate a code update (hot reload)
  if (getDataSource() === "mock") return sanitizeGrouping(mockState().grouping);
  try {
    return sanitizeGrouping(await getSongGrouping());
  } catch (err) {
    console.error(`[song groups] ${err.message}`);
    return emptyGrouping();
  }
}

// change: see applyGroupingChange() in ./song-groups.js.
// by / name: email and name of who did it, kept in the history.
// Returns { grouping } (the new settings, saved) or { error }.
export async function changeSongGrouping(change, { by, name } = {}) {
  if (getDataSource() === "mock") {
    const state = mockState();
    const result = applyGroupingChange(state.grouping, change, { by, name });
    if (result.grouping) state.grouping = result.grouping;
    return result;
  }
  let result;
  await updateSongGrouping(current => {
    result = applyGroupingChange(current, change, { by, name });
    return result.grouping; // undefined (nothing written) on an error
  });
  return result;
}
