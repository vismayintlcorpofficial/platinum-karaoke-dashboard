"use client";

import { createContext, useContext, useMemo, useState } from "react";
import { buildDataset } from "@/lib/admin/dataset";
import { createAnalytics } from "@/lib/admin/analytics";
import { sanitizeGrouping } from "@/lib/admin/song-groups";
import { buildSongIndex } from "./_songs";

/* ------------------------------------------------------------------ */
/*  Admin data for every page. The server layout (admin/layout.js)     */
/*  loads it from the store, or demo data when DATA_SOURCE=mock, and   */
/*  the shell passes it in here. router.refresh() fetches it again.    */
/*                                                                     */
/*  const { PLAYBACK, USERS, getTopSongs, SONG_GROUPS } = useAdminData()*/
/*                                                                     */
/*  SONG_GROUPING / setSongGrouping: the song groups saved on the      */
/*  Settings page. After a save the Settings page hands the new        */
/*  settings to setSongGrouping, so every page regroups straight away  */
/*  without downloading the plays again.                               */
/* ------------------------------------------------------------------ */
const AdminDataContext = createContext(null);

export function AdminDataProvider({ payload, children }) {
  const base = useMemo(() => {
    const dataset = buildDataset(payload);
    return { ...dataset, ...createAnalytics(dataset) };
  }, [payload]);

  // Settings saved in this browser since `payload` was loaded. Tied to
  // the payload it was made for, so a refresh (new payload) wins again.
  const [edited, setEdited] = useState(null);
  const grouping =
    edited && edited.payload === payload ? edited.grouping : base.SONG_GROUPING;

  const value = useMemo(
    () => ({
      ...base,
      SONG_GROUPING: grouping,
      setSongGrouping: next =>
        setEdited({ payload, grouping: sanitizeGrouping(next) }),
      ...buildSongIndex(base.SONGS, grouping),
    }),
    [base, grouping, payload],
  );
  return (
    <AdminDataContext.Provider value={value}>
      {children}
    </AdminDataContext.Provider>
  );
}

export function useAdminData() {
  const value = useContext(AdminDataContext);
  if (!value) throw new Error("useAdminData() must be used inside <AdminDataProvider>.");
  return value;
}
