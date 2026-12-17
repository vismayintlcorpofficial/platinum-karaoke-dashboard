"use client";

import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { filterByRange } from "@/lib/admin/analytics";
import { useAdminData } from "../_data-context";
import {
  groupTitle,
  groupArtist,
  TypeBadge,
  TypeBadges,
  VersionsTag,
} from "../_songs";
import {
  Card,
  Skeleton,
  ErrorState,
  DateRangeFilter,
  DataTable,
  StatCard,
  useSimulatedLoad,
  resolvePreset,
  fmtDateFull,
} from "../_shared";

/* ------------------------------------------------------------------ */
/*  Songs list                                                         */
/* ------------------------------------------------------------------ */
function SongsPage({ initialQuery, goSong }) {
  const { NOW, SONG_GROUPS, playsForSongs } = useAdminData();
  const [range, setRange] = useState(() => ({
    preset: "This Month",
    ...resolvePreset("This Month", undefined, undefined, NOW),
  }));
  const loading = useSimulatedLoad([]);
  const rows = useMemo(() => {
    return SONG_GROUPS.map(group => {
      const songNumbers = group.songs.map(song => song.songNumber);
      const records = playsForSongs(songNumbers);
      const rangeRecords = filterByRange(records, range.start, range.end);
      const last = records.reduce(
        (latest, record) =>
          !latest || record.playedAt > latest ? record.playedAt : latest,
        null,
      );
      return {
        id: group.id,
        firstNumber: songNumbers[0],
        versions: group.songs.length,
        songNumber: songNumbers.join(", "),
        title: groupTitle(group),
        artist: groupArtist(group),
        types: group.songs.map(song => song.type),
        typeLabel: group.songs.map(song => song.type).join(", "),
        totalPlays: rangeRecords.length,
        lastPlayed: last ? fmtDateFull(last) : "Never",
      };
    });
  }, [SONG_GROUPS, playsForSongs, range]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-neutral-900">
          Karaoke Songs
        </h2>
        <p className="text-sm text-neutral-500">
          All played songs in the karaoke library. Songs with more than one
          version can be opened to compare them.
        </p>
      </div>
      <Card className="p-4">
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-neutral-500">
            Showing play counts for{" "}
            <span className="font-medium text-neutral-700">{range.preset}</span>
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
            searchKeys={["songNumber", "title", "artist", "typeLabel"]}
            searchPlaceholder="Search by number, title, artist or type…"
            initialSort={{ key: "totalPlays", dir: "desc" }}
            data={rows}
            defaultQuery={initialQuery}
            onRowClick={row => goSong(row.firstNumber)}
            isRowClickable={row => row.versions > 1}
            columns={[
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
                key: "typeLabel",
                label: "Type",
                sortable: true,
                render: r => <TypeBadges types={r.types} />,
              },
              {
                key: "totalPlays",
                label: `Total Plays (${range.preset})`,
                sortable: true,
                align: "right",
                render: r => r.totalPlays.toLocaleString(),
              },
              {
                key: "lastPlayed",
                label: "Last Played",
                sortable: true,
                align: "right",
              },
            ]}
          />
        )}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Song detail: every version + who sang which version                */
/* ------------------------------------------------------------------ */
function SongDetail({ songNumber, onBack, goUser }) {
  const { NOW, SONG_GROUPS, USER_BY_ID, playsForSongs } = useAdminData();
  const group = SONG_GROUPS.find(g =>
    g.songs.some(song => song.songNumber === songNumber),
  );
  const [range, setRange] = useState(() => ({
    preset: "This Year",
    ...resolvePreset("This Year", undefined, undefined, NOW),
  }));
  const loading = useSimulatedLoad([songNumber]);

  const allRecords = useMemo(() => {
    if (!group) return [];
    return playsForSongs(group.songs.map(song => song.songNumber));
  }, [group, playsForSongs]);

  const rangeRecords = useMemo(
    () => filterByRange(allRecords, range.start, range.end),
    [allRecords, range],
  );

  // One row per version (song number)
  const versions = useMemo(() => {
    if (!group) return [];
    return group.songs.map(song => {
      const records = rangeRecords.filter(
        r => r.songNumber === song.songNumber,
      );
      const last = allRecords.find(r => r.songNumber === song.songNumber);
      return {
        id: song.songNumber,
        songNumber: song.songNumber,
        title: song.title.trim(),
        type: song.type,
        plays: records.length,
        singers: new Set(records.map(r => r.userId)).size,
        lastPlayed: last ? fmtDateFull(last.playedAt) : "Never",
        _last: last ? last.playedAt.getTime() : 0,
      };
    });
  }, [group, rangeRecords, allRecords]);

  // One row per singer + song number
  const singers = useMemo(() => {
    if (!group) return [];
    const typeByNumber = new Map(group.songs.map(s => [s.songNumber, s.type]));
    const counts = new Map();
    rangeRecords.forEach(record => {
      const key = `${record.userId}|${record.songNumber}`;
      const row = counts.get(key);
      if (row) row.plays += 1;
      else
        counts.set(key, {
          id: key,
          userId: record.userId,
          name: USER_BY_ID.get(record.userId)?.name ?? record.userId,
          songNumber: record.songNumber,
          type: typeByNumber.get(record.songNumber),
          plays: 1,
        });
    });
    return [...counts.values()];
  }, [group, rangeRecords, USER_BY_ID]);

  if (!group)
    return (
      <ErrorState message={`No song with number "${songNumber}" was found.`} />
    );

  const lastPlayed = allRecords[0]?.playedAt;
  const differentSingers = new Set(allRecords.map(r => r.userId)).size;
  const rangeKey = `${range.preset}-${range.start.getTime()}-${range.end.getTime()}`;

  return (
    <div className="space-y-5">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm text-neutral-500 hover:text-neutral-800"
      >
        <ArrowLeft size={15} /> Back to Songs
      </button>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <Card className="p-5 col-span-2 lg:col-span-1">
          <h2 className="text-xl font-semibold text-neutral-900">
            {groupTitle(group)}
          </h2>
          <p className="text-sm text-neutral-500">
            {groupArtist(group)}
            {lastPlayed && <> · Last played {fmtDateFull(lastPlayed)}</>}
          </p>
          <div className="mt-2 flex flex-wrap gap-1">
            {group.songs.map(song => (
              <TypeBadge key={song.songNumber} type={song.type} />
            ))}
          </div>
        </Card>
        <StatCard
          label="Versions"
          value={group.songs.length.toLocaleString()}
          loading={loading}
        />
        <StatCard
          label="Total Plays"
          value={allRecords.length.toLocaleString()}
          sub={`${differentSingers.toLocaleString()} different singers`}
          loading={loading}
        />
      </div>

      <Card className="p-4">
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-neutral-900">Versions</h3>
            <p className="text-sm text-neutral-500">
              Showing{" "}
              <span className="font-medium text-neutral-700">
                {range.preset}
              </span>
            </p>
          </div>
          <DateRangeFilter value={range} onChange={setRange} />
        </div>
        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: group.songs.length }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : (
          <DataTable
            key={`versions-${rangeKey}`}
            pageSize={10}
            initialSort={{ key: "plays", dir: "desc" }}
            data={versions}
            columns={[
              { key: "songNumber", label: "Song #", sortable: true },
              {
                key: "type",
                label: "Type",
                sortable: true,
                render: r => <TypeBadge type={r.type} />,
              },
              { key: "title", label: "Listed As", sortable: true },
              {
                key: "singers",
                label: "Singers",
                sortable: true,
                align: "right",
              },
              {
                key: "plays",
                label: "Total Plays",
                sortable: true,
                align: "right",
                render: r => r.plays.toLocaleString(),
              },
              {
                key: "_last",
                label: "Last Played",
                sortable: true,
                align: "right",
                render: r => r.lastPlayed,
              },
            ]}
          />
        )}
      </Card>
    </div>
  );
}

function SongsRouteContent() {
  const router = useRouter();
  const params = useSearchParams();
  const songNumber = params.get("song");

  if (songNumber) {
    return (
      <SongDetail
        songNumber={songNumber}
        onBack={() => router.push("/admin/songs")}
        goUser={id =>
          router.push(`/admin/users?user=${encodeURIComponent(id)}`)
        }
      />
    );
  }

  return (
    <SongsPage
      goSong={number =>
        router.push(`/admin/songs?song=${encodeURIComponent(number)}`)
      }
    />
  );
}

export default function SongsRoute() {
  return (
    <Suspense
      fallback={
        <div className="p-4 text-sm text-neutral-500">Loading songs…</div>
      }
    >
      <SongsRouteContent />
    </Suspense>
  );
}
