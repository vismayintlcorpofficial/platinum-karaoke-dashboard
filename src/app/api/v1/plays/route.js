// POST /api/v1/plays  Record one or more song plays (main ingest endpoint)
// GET  /api/v1/plays  Read back recent plays (for checking an integration)
import { requireApiKey } from "@/lib/api/auth";
import { ApiError, asBatch, allRejected, handler, partition, readJson } from "@/lib/api/http";
import { normalizePlay } from "@/lib/api/validate";
import { insertPlays, listPlays } from "@/lib/store";

const MAX_PLAYS_PER_REQUEST = 1000;

export const POST = handler(async request => {
  const key = requireApiKey(request);
  const body = await readJson(request);
  const items = asBatch(body, "plays", MAX_PLAYS_PER_REQUEST);

  const now = new Date();
  const { valid, rejected } = partition(items, item => normalizePlay(item, now));
  if (!valid.length) throw allRejected(rejected);

  const result = await insertPlays(valid, { source: key.name });
  return {
    status: 200,
    body: {
      received: items.length,
      accepted: result.accepted.length,
      duplicates: result.duplicates.length,
      rejected,
      ids: result.accepted,
      duplicateIds: result.duplicates,
      songsCreated: result.songsCreated,
      usersCreated: result.usersCreated,
    },
  };
});

function parseDate(params, name) {
  const raw = params.get(name);
  if (!raw) return undefined;
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) {
    throw new ApiError(400, "invalid_query", `'${name}' must be an ISO 8601 date or date-time.`);
  }
  return new Date(ms);
}

export const GET = handler(async request => {
  requireApiKey(request);
  const params = new URL(request.url).searchParams;
  const limitRaw = params.get("limit");
  const limit = limitRaw === null ? 100 : Number(limitRaw);
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
    throw new ApiError(400, "invalid_query", "'limit' must be a whole number from 1 to 1000.");
  }
  const plays = await listPlays({
    from: parseDate(params, "from"),
    to: parseDate(params, "to"),
    songNumber: params.get("songNumber") || undefined,
    userId: params.get("userId") || undefined,
    limit,
  });
  return { body: { count: plays.length, plays } };
});
