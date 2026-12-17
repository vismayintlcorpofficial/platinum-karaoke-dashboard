"use client";

import { useState, Suspense, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { addDays } from "@/lib/admin/dates";
import { filterByRange } from "@/lib/admin/analytics";
import { useAdminData } from "../_data-context";

import {
  Card,
  Skeleton,
  ErrorState,
  DataTable,
  DateRangeFilter,
  StatCard,
  useSimulatedLoad,
  resolvePreset,
  fmtDateFull,
} from "../_shared";
import { PlaysChart, RangeBar } from "../_plays-chart";

// ---------------------------------------------------------------------------
// Users list
// ---------------------------------------------------------------------------

function Users({ goUser }) {
  const { NOW, USERS, PLAYS_BY_USER, GROUP_BY_NUMBER } = useAdminData();
  const [range, setRange] = useState(() => ({
    preset: "This Month",
    ...resolvePreset("This Month", undefined, undefined, NOW),
  }));

  const rows = useMemo(() => {
    const today = new Date(NOW);
    today.setHours(0, 0, 0, 0);
    const weekAgo = addDays(NOW, -7);
    const monthAgo = addDays(NOW, -30);
    const yearAgo = addDays(NOW, -365);
    return USERS.map(user => {
      const records = PLAYS_BY_USER.get(user.id) ?? [];
      const rangeRecords = filterByRange(records, range.start, range.end);

      const thisDay = records.filter(record => record.playedAt >= today).length;
      const thisWeek = records.filter(
        record => record.playedAt >= weekAgo,
      ).length;
      const thisMonth = records.filter(
        record => record.playedAt >= monthAgo,
      ).length;
      const thisYear = records.filter(
        record => record.playedAt >= yearAgo,
      ).length;

      return {
        id: user.id,
        name: user.name,
        totalPlays: rangeRecords.length,
        uniqueSongs: new Set(
          rangeRecords.map(
            record => GROUP_BY_NUMBER.get(record.songNumber)?.id,
          ),
        ).size,
        thisDay,
        thisWeek,
        thisMonth,
        thisYear,
      };
    });
  }, [NOW, USERS, PLAYS_BY_USER, GROUP_BY_NUMBER, range]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-neutral-900">Users</h2>
        <p className="text-sm text-neutral-500">All users that played songs</p>
      </div>
      <Card className="p-4">
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-neutral-500">
            Showing play counts for{" "}
            <span className="font-medium text-neutral-700">{range.preset}</span>
          </p>
          <DateRangeFilter value={range} onChange={setRange} />
        </div>
        <DataTable
          pageSize={10}
          showPageSizeControl
          searchKeys={["name"]}
          searchPlaceholder="Search Users..."
          onRowClick={row => goUser(row.id)}
          initialSort={{ key: "totalPlays", dir: "desc" }}
          data={rows}
          columns={[
            {
              key: "name",
              label: "User",
              sortable: true,
            },
            {
              key: "uniqueSongs",
              label: `Song Variations (Songs Performed)`,
              sortable: true,
              align: "right",
              render: r => r.uniqueSongs.toLocaleString(),
            },
            {
              key: "totalPlays",
              label: `Total plays (${range.preset})`,
              sortable: true,
              align: "right",
              render: r => r.totalPlays.toLocaleString(),
            },
          ]}
        ></DataTable>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// User detail
// ---------------------------------------------------------------------------

function UserDetail({ userId, onBack }) {
  const { NOW, USER_BY_ID, getUserStats, getTopSongs } = useAdminData();
  const user = USER_BY_ID.get(userId);
  const [range, setRange] = useState(() => ({
    preset: "This Year",
    ...resolvePreset("This Year", undefined, undefined, NOW),
  }));
  const loading = useSimulatedLoad([userId]);
  const stats = useMemo(() => getUserStats(userId), [getUserStats, userId]);

  // One date range drives both the chart and the songs table
  const rangeRecords = useMemo(
    () => filterByRange(stats.records, range.start, range.end),
    [stats, range],
  );

  // One row per song: song number, title, artist, and how many times sung
  const songs = useMemo(
    () => getTopSongs(rangeRecords),
    [getTopSongs, rangeRecords],
  );

  if (!user)
    return <ErrorState message={`No user with ID "${userId}" was found.`} />;

  return (
    <div className="space-y-5">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm text-neutral-500 hover:text-neutral-800"
      >
        <ArrowLeft size={15} /> Back to Users
      </button>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <Card className="p-5 col-span-2 lg:col-span-1">
          <h2 className="text-xl font-semibold text-neutral-900">
            {user.name}
          </h2>
          <p className="text-sm text-neutral-500">
            {user.id}
            {stats.lastPlayed && (
              <> · Last sang on {fmtDateFull(stats.lastPlayed)}</>
            )}
          </p>
        </Card>
        <StatCard
          label="Song Variations (Songs Performed)"
          value={stats.uniqueSongs.toLocaleString()}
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
            Songs {user.name} sang
          </h3>
          <p className="text-sm text-neutral-500">
            Showing{" "}
            <span className="font-medium text-neutral-700">{range.preset}</span>
          </p>
        </div>
        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : (
          <DataTable
            key={`${range.preset}-${range.start.getTime()}-${range.end.getTime()}`}
            pageSize={10}
            showPageSizeControl
            searchKeys={["songNumber", "title", "artist"]}
            searchPlaceholder="Search songs or artists…"
            initialSort={{ key: "plays", dir: "desc" }}
            emptyMessage="This user didn't sing any songs in this period."
            data={songs.map(s => ({ ...s, id: s.songNumber }))}
            columns={[
              { key: "songNumber", label: "Song #", sortable: true },
              { key: "title", label: "Song Title", sortable: true },
              { key: "artist", label: "Artist", sortable: true },
              {
                key: "plays",
                label: "Times Sung",
                sortable: true,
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

// ---------------------------------------------------------------------------
// Route
// ---------------------------------------------------------------------------

function UsersRouteContent() {
  const router = useRouter();
  const params = useSearchParams();
  const userId = params.get("user");

  if (userId) {
    return (
      <UserDetail userId={userId} onBack={() => router.push("/admin/users")} />
    );
  }

  return (
    <Users
      goUser={id => router.push(`/admin/users?user=${encodeURIComponent(id)}`)}
    />
  );
}

export default function UsersRoute() {
  return (
    <Suspense
      fallback={
        <div className="p-4 text-sm text-neutral-500"> Loading users...</div>
      }
    >
      <UsersRouteContent />
    </Suspense>
  );
}
