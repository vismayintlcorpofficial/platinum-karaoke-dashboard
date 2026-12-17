/* ------------------------------------------------------------------ */
/*  Loads the data the admin pages show. SERVER ONLY.                  */
/*                                                                     */
/*  DATA_SOURCE=live (default)  data received through /api/v1          */
/*  DATA_SOURCE=mock            built-in demo data, nothing stored     */
/*                                                                     */
/*  ADMIN_HISTORY_DAYS (default 800) limits how many days of plays are */
/*  sent to the browser. 800 covers "This Year" and the year before it */
/*  (used for the % change). 0 = everything.                           */
/* ------------------------------------------------------------------ */
import { getSnapshot, getStats } from "@/lib/store";
import { getConfiguredKeys } from "@/lib/api/auth";
import { generateMockData } from "./mock-data";
import { serializeDataset } from "./dataset";
import { addDays } from "./dates";

export function getDataSource() {
  return (process.env.DATA_SOURCE || "live").trim().toLowerCase() === "mock"
    ? "mock"
    : "live";
}

function historyDays() {
  const raw = process.env.ADMIN_HISTORY_DAYS;
  if (raw === undefined || raw === "") return 800;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 800;
}

export async function loadAdminPayload() {
  const now = new Date();

  if (getDataSource() === "mock") {
    return serializeDataset({
      ...generateMockData(now),
      now,
      meta: { source: "mock", loadedAt: now.toISOString() },
    });
  }

  const days = historyDays();
  const since = days ? addDays(now, -days) : undefined;
  const [snapshot, stats] = await Promise.all([getSnapshot({ since }), getStats()]);
  return serializeDataset({
    ...snapshot,
    now,
    meta: {
      source: "live",
      loadedAt: now.toISOString(),
      historyDays: days,
      totals: { songs: stats.songs, users: stats.users, plays: stats.plays },
      lastPlayedAt: stats.lastPlayedAt,
      lastReceivedAt: stats.lastReceivedAt,
      apiKeys: getConfiguredKeys().map(k => k.name),
    },
  });
}
