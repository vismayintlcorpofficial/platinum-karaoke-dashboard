// POST /api/v1/songs  Add or update songs in the catalogue
// GET  /api/v1/songs  List the catalogue
import { requireApiKey } from "@/lib/api/auth";
import { asBatch, allRejected, handler, partition, readJson } from "@/lib/api/http";
import { normalizeSong } from "@/lib/api/validate";
import { listSongs, upsertSongs } from "@/lib/store";

const MAX_SONGS_PER_REQUEST = 5000;

export const POST = handler(async request => {
  requireApiKey(request);
  const body = await readJson(request);
  const items = asBatch(body, "songs", MAX_SONGS_PER_REQUEST);

  const { valid, rejected } = partition(items, normalizeSong);
  if (!valid.length) throw allRejected(rejected);

  // If the same song number appears twice in one request, the last one wins
  const bySongNumber = new Map(valid.map(song => [song.songNumber, song]));
  const result = await upsertSongs([...bySongNumber.values()]);
  return {
    body: { received: items.length, ...result, rejected },
  };
});

export const GET = handler(async request => {
  requireApiKey(request);
  const songs = await listSongs();
  songs.sort((a, b) => a.songNumber.localeCompare(b.songNumber, undefined, { numeric: true }));
  return { body: { count: songs.length, songs } };
});
