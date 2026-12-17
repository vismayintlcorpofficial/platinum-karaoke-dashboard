"use client";

import { useMemo } from "react";
import { startOfDay } from "@/lib/admin/dates";
import {
  Card,
  Skeleton,
  DateRangeFilter,
  PlaybackOverviewChart,
  diffDaysInclusive,
  fmtDate,
  fmtDateFull,
} from "./_shared";

/* ------------------------------------------------------------------ */
/*  Plays-over-time chart, driven by a page-level date range           */
/* ------------------------------------------------------------------ */

/** Picks a sensible grouping for the length of the selected range. */
function pickGranularity(start, end) {
  const days = diffDaysInclusive(start, end);
  if (days <= 1) return "hour"; // Today
  if (days <= 31) return "day"; // This/Last Week, This/Last Month
  if (days <= 91) return "week"; // longer custom ranges
  return "month"; // This Year, very long custom ranges
}

const hourLabel = d => d.toLocaleTimeString("en-US", { hour: "numeric" });

/**
 * Splits records into buckets covering [start, end].
 * Each point is { label, fullLabel, plays } — the shape
 * PlaybackOverviewChart and the shared ChartTooltip expect.
 */
export function buildSeries(records, start, end) {
  const granularity = pickGranularity(start, end);
  const rangeEnd = end.getTime();
  const buckets = [];

  if (granularity === "hour") {
    const day = startOfDay(start);
    for (let h = 0; h < 24; h++) {
      const s = new Date(day);
      s.setHours(h);
      const e = new Date(day);
      e.setHours(h + 1);
      if (s.getTime() > rangeEnd) break;
      buckets.push({
        start: s,
        end: e,
        label: hourLabel(s),
        fullLabel: `${fmtDateFull(s)}, ${hourLabel(s)} – ${hourLabel(e)}`,
      });
    }
  } else if (granularity === "month") {
    const spansYears = start.getFullYear() !== end.getFullYear();
    let cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    while (cursor.getTime() <= rangeEnd) {
      const next = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
      buckets.push({
        start: cursor,
        end: next,
        label: fmtDate(
          cursor,
          spansYears ? { month: "short", year: "2-digit" } : { month: "short" },
        ),
        fullLabel: fmtDate(cursor, { month: "long", year: "numeric" }),
      });
      cursor = next;
    }
  } else {
    const size = granularity === "week" ? 7 : 1;
    let cursor = startOfDay(start);
    while (cursor.getTime() <= rangeEnd) {
      const next = new Date(cursor);
      next.setDate(cursor.getDate() + size);
      const last = new Date(Math.min(next.getTime() - 1, rangeEnd));
      buckets.push({
        start: cursor,
        end: next,
        label: fmtDate(cursor),
        fullLabel:
          size === 1
            ? fmtDateFull(cursor)
            : `${fmtDate(cursor)} – ${fmtDateFull(last)}`,
      });
      cursor = next;
    }
  }

  const plays = new Array(buckets.length).fill(0);
  for (const record of records) {
    const t = new Date(record.playedAt).getTime();
    for (let i = 0; i < buckets.length; i++) {
      if (t >= buckets[i].start.getTime() && t < buckets[i].end.getTime()) {
        plays[i]++;
        break;
      }
    }
  }

  return {
    granularity,
    series: buckets.map((b, i) => ({
      label: b.label,
      fullLabel: b.fullLabel,
      plays: plays[i],
    })),
  };
}

/** `records` should already be filtered to [start, end]. */
export function PlaysChart({ records, start, end, loading }) {
  const { granularity, series } = useMemo(
    () => buildSeries(records, start, end),
    [records, start, end],
  );

  return (
    <Card className="p-4">
      <div className="mb-4">
        <h3 className="text-sm font-semibold text-neutral-900">
          Plays over time
        </h3>
        {/* Data-dependent text waits for `loading`, like the StatCards, so the
            server render and the first client render always match. */}
        {loading ? (
          <Skeleton className="mt-1.5 h-4 w-40" />
        ) : (
          <p className="text-sm text-neutral-500">
            <span className="font-medium text-neutral-700">
              {records.length.toLocaleString()}
            </span>{" "}
            {records.length === 1 ? "play" : "plays"} · grouped by {granularity}
          </p>
        )}
      </div>
      <PlaybackOverviewChart series={series} loading={loading} />
    </Card>
  );
}

export function fmtRange(start, end) {
  return startOfDay(start).getTime() === startOfDay(end).getTime()
    ? fmtDateFull(start)
    : `${fmtDate(start)} – ${fmtDateFull(end)}`;
}

/** The page-level date filter row that drives the chart and tables below it. */
export function RangeBar({ range, onChange }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-neutral-500">
        Showing{" "}
        <span className="font-medium text-neutral-700">{range.preset}</span>
        {" · "}
        {fmtRange(range.start, range.end)}
      </p>
      <DateRangeFilter value={range} onChange={onChange} />
    </div>
  );
}
