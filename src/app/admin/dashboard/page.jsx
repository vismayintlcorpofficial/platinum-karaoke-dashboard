"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
} from "recharts";
import { PlayCircle } from "lucide-react";
import { filterByRange, getTotalPlays } from "@/lib/admin/analytics";
import { useAdminData } from "../_data-context";
import { TypeBadge, TypeBadges, VersionsTag } from "../_songs";
import {
  Card,
  Skeleton,
  EmptyState,
  DateRangeFilter,
  DataTable,
  ChartTooltip,
  StatCard,
  PlaybackOverviewChart,
  useSimulatedLoad,
  previousPeriod,
  pctChange,
  resolvePreset,
} from "../_shared";
import { buildSeries } from "../_plays-chart";

function initials(name) {
  return String(name)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0])
    .join("")
    .toUpperCase();
}

function Dashboard({ goSong, goArtist, goUser, presetSearch }) {
  const {
    NOW,
    PLAYBACK,
    ARTIST_NAMES,
    USER_BY_ID,
    SONG_GROUPS,
    GROUP_BY_NUMBER,
    getTopSongGroups,
    getUniqueArtists,
  } = useAdminData();
  const [range, setRange] = useState(() => ({
    preset: "This Month",
    ...resolvePreset("This Month", undefined, undefined, NOW),
  }));
  const loading = useSimulatedLoad([range.preset, range.start?.getTime()]);

  const records = useMemo(
    () => filterByRange(PLAYBACK, range.start, range.end),
    [PLAYBACK, range],
  );
  const prevRange = useMemo(
    () => previousPeriod(range.start, range.end),
    [range],
  );
  const prevRecords = useMemo(
    () => filterByRange(PLAYBACK, prevRange.start, prevRange.end),
    [PLAYBACK, prevRange],
  );

  const totalPlays = getTotalPlays(records);
  const prevTotalPlays = getTotalPlays(prevRecords);
  // Versions of the same song (different song numbers) count as one song
  const uniqueSongs = new Set(
    records.map(r => GROUP_BY_NUMBER.get(r.songNumber)?.id),
  ).size;
  const uniqueArtists = getUniqueArtists(records);
  // One bucket per hour/day/week/month across the WHOLE selected range,
  // including days with no plays, so each preset shows its own span.
  const series = useMemo(
    () => buildSeries(records, range.start, range.end).series,
    [records, range],
  );
  const topSongs = useMemo(
    () => getTopSongGroups(records, 50),
    [getTopSongGroups, records],
  );
  const topSong = topSongs[0];
  const topSongClickable = topSong?.versions > 1;

  // Users with the most plays in the selected range
  const topUsers = useMemo(() => {
    const counts = new Map();
    for (const r of records) {
      counts.set(r.userId, (counts.get(r.userId) ?? 0) + 1);
    }
    return [...counts]
      .map(([id, plays]) => ({
        id,
        name: USER_BY_ID.get(id)?.name ?? id,
        plays,
      }))
      .sort((a, b) => b.plays - a.plays)
      .slice(0, 8);
  }, [records, USER_BY_ID]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-neutral-900">Dashboard</h2>
          <p className="text-sm text-neutral-500">
            Monitor karaoke playback activity and song performance.
          </p>
        </div>
        <DateRangeFilter value={range} onChange={setRange} />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total Plays"
          value={totalPlays.toLocaleString()}
          change={pctChange(totalPlays, prevTotalPlays)}
          sub="vs. previous period"
          loading={loading}
        />
        <StatCard
          label="Unique Songs"
          value={uniqueSongs.toLocaleString()}
          sub={`out of ${SONG_GROUPS.length} in library`}
          loading={loading}
        />
        <StatCard
          label="Artists Played"
          value={uniqueArtists.toLocaleString()}
          sub={`out of ${ARTIST_NAMES.length} total`}
          loading={loading}
        />
        {loading ? (
          <StatCard label="Most Played Song" loading />
        ) : topSong ? (
          <Card
            className={
              "border-[var(--brand-primary)]/40 bg-gradient-to-br from-[var(--brand-primary)]/15 to-white p-4 transition-colors" +
              (topSongClickable
                ? " cursor-pointer hover:from-[var(--brand-primary)]/20"
                : "")
            }
            onClick={
              topSongClickable ? () => goSong(topSong.firstNumber) : undefined
            }
          >
            <p className="text-xs font-medium text-black">Most Played Song</p>
            <p className="mt-1.5 truncate text-lg font-semibold text-neutral-900">
              {topSong.title}
            </p>
            <p className="truncate text-sm text-neutral-500">
              {topSong.artist} &middot; Song #{topSong.songNumber}
            </p>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <p className="text-sm font-medium tabular-nums text-black">
                {topSong.plays.toLocaleString()} plays
              </p>
              <TypeBadges types={topSong.types} />
            </div>
          </Card>
        ) : (
          <Card className="p-4">
            <EmptyState
              title="No plays yet"
              message="No songs were played in this range."
            />
          </Card>
        )}
      </div>

      <Card className="p-4">
        <div className="mb-1 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-neutral-900">
              Karaoke Playback Overview
            </h3>
            <p className="text-xs text-neutral-500">
              Number of songs played during the selected period.
            </p>
          </div>
        </div>
        {!loading && records.length === 0 ? (
          <EmptyState
            title="No playback data"
            message="There are no karaoke plays for the selected date range."
          />
        ) : (
          <PlaybackOverviewChart series={series} loading={loading} />
        )}
      </Card>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="p-4 xl:col-span-2">
          <h3 className="mb-3 text-sm font-semibold text-neutral-900">
            Most Played Songs
          </h3>
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-9 w-full" />
              ))}
            </div>
          ) : topSongs.length === 0 ? (
            <EmptyState
              title="No plays yet"
              message="No songs were played for the selected date range."
            />
          ) : (
            <DataTable
              pageSize={8}
              searchKeys={["title", "artist", "songNumber", "typeLabel", "aliases"]}
              searchPlaceholder="Search song, artist, # or type…"
              onRowClick={row => goSong(row.firstNumber)}
              isRowClickable={row => row.versions > 1}
              columns={[
                {
                  key: "rank",
                  label: "Rank",
                  render: r => `#${topSongs.indexOf(r) + 1}`,
                },
                { key: "songNumber", label: "Song #", sortable: true },
                {
                  key: "title",
                  label: "Song Title",
                  sortable: true,
                  render: r => (
                    <span className="inline-flex items-center gap-2">
                      {r.title}
                      <VersionsTag count={r.versions} />
                    </span>
                  ),
                },
                { key: "artist", label: "Artist", sortable: true },
                {
                  key: "plays",
                  label: "Plays",
                  sortable: true,
                  align: "right",
                  render: r => r.plays.toLocaleString(),
                },
              ]}
              data={topSongs}
            />
          )}
        </Card>

        <Card className="flex flex-col p-4">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-neutral-900">
              Top Users
            </h3>
            <p className="text-xs text-neutral-500">
              Most active singers in the selected period.
            </p>
          </div>

          {loading ? (
            <div className="space-y-2">
              <Skeleton className="h-[76px] w-full" />
              {Array.from({ length: 7 }).map((_, i) => (
                <Skeleton key={i} className="h-11 w-full" />
              ))}
            </div>
          ) : topUsers.length === 0 ? (
            <EmptyState
              title="No users yet"
              message="No one sang in the selected date range."
            />
          ) : (
            <>
              {/* #1 user, styled like the Most Played Song card */}
              <button
                onClick={() => goUser(topUsers[0].id)}
                className="flex w-full items-center gap-3 rounded-xl border border-[var(--brand-primary)]/40 bg-gradient-to-br from-[var(--brand-primary)]/15 to-white p-3 text-left transition-colors hover:from-[var(--brand-primary)]/25"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-neutral-600">
                    Top Singer
                  </p>
                  <p className="truncate text-base font-semibold text-neutral-900">
                    {topUsers[0].name}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-lg font-semibold tabular-nums leading-tight text-neutral-900">
                    {topUsers[0].plays.toLocaleString()}
                  </p>
                  <p className="text-xs text-neutral-500">plays</p>
                </div>
              </button>

              {/* #2 onward */}
              <div className="mt-2 divide-y divide-neutral-100">
                {topUsers.slice(1).map((u, i) => (
                  <button
                    key={u.id}
                    onClick={() => goUser(u.id)}
                    className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-neutral-50"
                  >
                    <span className="w-4 shrink-0 text-center text-xs font-medium tabular-nums text-neutral-400">
                      {i + 2}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-neutral-800">
                        {u.name}
                      </p>
                      <p className="text-xs text-neutral-500">
                        {totalPlays
                          ? `${Math.round((u.plays / totalPlays) * 100)}% of all plays`
                          : ""}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-medium tabular-nums text-neutral-800">
                      {u.plays.toLocaleString()}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  return (
    <Dashboard
      goSong={number =>
        router.push(`/admin/songs?song=${encodeURIComponent(number)}`)
      }
      goArtist={artist =>
        router.push(`/admin/artists?artist=${encodeURIComponent(artist)}`)
      }
      goUser={id => router.push(`/admin/users?user=${encodeURIComponent(id)}`)}
    />
  );
}
