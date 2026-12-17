"use client";

import { createContext, useContext, useMemo } from "react";
import { buildDataset } from "@/lib/admin/dataset";
import { createAnalytics } from "@/lib/admin/analytics";
import { buildSongIndex } from "./_songs";

/* ------------------------------------------------------------------ */
/*  Admin data for every page. The server layout (admin/layout.js)     */
/*  loads it from the store, or demo data when DATA_SOURCE=mock, and   */
/*  the shell passes it in here. router.refresh() fetches it again.    */
/*                                                                     */
/*  const { PLAYBACK, USERS, getTopSongs, SONG_GROUPS } = useAdminData()*/
/* ------------------------------------------------------------------ */
const AdminDataContext = createContext(null);

export function AdminDataProvider({ payload, children }) {
  const value = useMemo(() => {
    const dataset = buildDataset(payload);
    return {
      ...dataset,
      ...createAnalytics(dataset),
      ...buildSongIndex(dataset.SONGS),
    };
  }, [payload]);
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
