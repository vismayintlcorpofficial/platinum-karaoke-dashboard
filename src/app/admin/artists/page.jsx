"use client";

export const dynamic = "force-dynamic";

import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { filterByRange } from "@/lib/admin/analytics";
import { useAdminData } from "../_data-context";
import {
   Card,
   Skeleton,
   EmptyState,
   ErrorState,
   DateRangeFilter,
   DataTable,
   StatCard,
   useSimulatedLoad,
   resolvePreset,
} from "../_shared";
import { PlaysChart, RangeBar } from "../_plays-chart";

function ArtistsPage({ goArtist }) {
   const { NOW, ARTIST_NAMES, getArtistStats } = useAdminData();
   const [range, setRange] = useState(() => ({
      preset: "This Month",
      ...resolvePreset("This Month", undefined, undefined, NOW),
   }));
   const loading = useSimulatedLoad([]);
   const rows = useMemo(() => {
      return ARTIST_NAMES.map(artist => {
         const st = getArtistStats(artist);
         return {
            id: artist,
            artist,
            songs: st.totalSongs,
            totalPlays: filterByRange(st.records, range.start, range.end)
               .length,
            thisDay: st.thisDay,
            thisWeek: st.thisWeek,
            thisMonth: st.thisMonth,
            thisYear: st.thisYear,
         };
      });
   }, [ARTIST_NAMES, getArtistStats, range]);

   return (
      <div className="space-y-5">
         <div>
            <h2 className="text-lg font-semibold text-neutral-900">Artists</h2>
            <p className="text-sm text-neutral-500">
               See which artists get the most karaoke play.
            </p>
         </div>
         <Card className="p-4">
            <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
               <p className="text-sm text-neutral-500">
                  Showing play counts for{" "}
                  <span className="font-medium text-neutral-700">
                     {range.preset}
                  </span>
               </p>
               <DateRangeFilter value={range} onChange={setRange} />
            </div>
            {loading ? (
               <div className="space-y-2">
                  {Array.from({ length: 8 }).map((_, i) => (
                     <Skeleton key={i} className="h-9 w-full" />
                  ))}
               </div>
            ) : (
               <DataTable
                  pageSize={10}
                  showPageSizeControl
                  searchKeys={["artist"]}
                  searchPlaceholder="Search artists…"
                  onRowClick={row => goArtist(row.artist)}
                  initialSort={{ key: "totalPlays", dir: "desc" }}
                  data={rows}
                  columns={[
                     { key: "artist", label: "Artist", sortable: true },
                     {
                        key: "songs",
                        label: "Songs",
                        sortable: true,
                        align: "right",
                     },
                     {
                        key: "totalPlays",
                        label: `Total Plays (${range.preset})`,
                        sortable: true,
                        align: "right",
                        render: r => r.totalPlays.toLocaleString(),
                     },
                  ]}
               />
            )}
         </Card>
      </div>
   );
}

function ArtistDetail({ artist, onBack, goSong }) {
   const { NOW, getArtistStats, getTopSongs } = useAdminData();
   const [range, setRange] = useState(() => ({
      preset: "This Year",
      ...resolvePreset("This Year", undefined, undefined, NOW),
   }));
   const loading = useSimulatedLoad([artist]);
   const stats = useMemo(
      () => getArtistStats(artist),
      [getArtistStats, artist],
   );

   // One date range drives both the chart and the songs table
   const rangeRecords = useMemo(() => {
      const numbers = new Set(stats.songs.map(s => s.songNumber));
      return filterByRange(stats.records, range.start, range.end).filter(r =>
         numbers.has(r.songNumber),
      );
   }, [stats, range]);

   const topSongs = useMemo(
      () => getTopSongs(rangeRecords, 50),
      [getTopSongs, rangeRecords],
   );

   if (!stats.totalSongs)
      return <ErrorState message={`No artist named "${artist}" was found.`} />;

   return (
      <div className="space-y-5">
         <button
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm text-neutral-500 hover:text-neutral-800"
         >
            <ArrowLeft size={15} /> Back to Artists
         </button>

         <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
            <Card className="p-5 col-span-2 lg:col-span-1">
               <h2 className="text-xl font-semibold text-neutral-900">
                  {artist}
               </h2>
               <p className="text-sm text-neutral-500">
                  {stats.totalSongs} songs in the karaoke library
               </p>
            </Card>
            <StatCard
               label="Total Songs"
               value={stats.totalSongs}
               loading={loading}
            />
            <StatCard
               label="Total Plays"
               value={stats.totalPlays.toLocaleString()}
               loading={loading}
            />
         </div>

         {/* Shared date range for the chart and the songs table */}
         <RangeBar range={range} onChange={setRange} />

         <PlaysChart
            records={rangeRecords}
            start={range.start}
            end={range.end}
            loading={loading}
         />

         <Card className="p-4">
            <div className="mb-3">
               <h3 className="text-sm font-semibold text-neutral-900">
                  {artist}&apos;s Most Played Songs
               </h3>
               <p className="text-sm text-neutral-500">
                  Showing{" "}
                  <span className="font-medium text-neutral-700">
                     {range.preset}
                  </span>
               </p>
            </div>
            {loading ? (
               <div className="space-y-2">
                  {Array.from({ length: 5 }).map((_, i) => (
                     <Skeleton key={i} className="h-9 w-full" />
                  ))}
               </div>
            ) : (
               <DataTable
                  key={`${range.preset}-${range.start.getTime()}-${range.end.getTime()}`}
                  pageSize={8}
                  onRowClick={row => goSong(row.songNumber)}
                  emptyMessage="No songs by this artist were played in this period."
                  data={topSongs.map(s => ({ ...s, id: s.songNumber }))}
                  columns={[
                     { key: "songNumber", label: "Song #" },
                     { key: "title", label: "Song Title" },
                     {
                        key: "plays",
                        label: "Plays",
                        align: "right",
                        render: r => r.plays.toLocaleString(),
                     },
                  ]}
               />
            )}
         </Card>
      </div>
   );
}

export default function ArtistsRoute() {
   return (
      <Suspense
         fallback={
            <div className="p-4 text-sm text-neutral-500">Loading artists…</div>
         }
      >
         <ArtistsRouteContent />
      </Suspense>
   );
}

function ArtistsRouteContent() {
   const router = useRouter();
   const params = useSearchParams();
   const artist = params.get("artist");

   if (artist) {
      return (
         <ArtistDetail
            artist={artist}
            onBack={() => router.push("/admin/artists")}
            goSong={number => router.push(`/admin/songs?number=${number}`)}
         />
      );
   }

   return (
      <ArtistsPage
         goArtist={name =>
            router.push(`/admin/artists?artist=${encodeURIComponent(name)}`)
         }
      />
   );
}
