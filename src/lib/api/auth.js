/* ------------------------------------------------------------------ */
/*  API key check for the /api/v1 endpoints. SERVER ONLY.              */
/*                                                                     */
/*  Keys come from INGEST_API_KEYS, comma separated. Give each key a   */
/*  name so stored plays record which machine / venue sent them:       */
/*    INGEST_API_KEYS="orchard-room-pcs:3f9c...,bugis:a81d..."         */
/*  A key without a name ("3f9c...") is named "key1", "key2", ...      */
/*                                                                     */
/*  Generate a key:  node scripts/generate-api-key.mjs                 */
/* ------------------------------------------------------------------ */
import { createHash, timingSafeEqual } from "node:crypto";
import { ApiError } from "./http";

export const DEV_API_KEY = "dev-ingest-key-change-me";
const MIN_KEY_LENGTH = 24;

function sha256(value) {
  return createHash("sha256").update(value).digest();
}

export function getConfiguredKeys() {
  const raw = process.env.INGEST_API_KEYS || "";
  const keys = raw
    .split(",")
    .map(s => s.trim())
    .filter(Boolean)
    .map((entry, i) => {
      const at = entry.lastIndexOf(":");
      return at > 0
        ? { name: entry.slice(0, at).trim(), key: entry.slice(at + 1).trim() }
        : { name: `key${i + 1}`, key: entry };
    })
    .filter(k => k.key.length >= MIN_KEY_LENGTH);

  if (keys.length) return keys;
  // Development only, so the API can be tried before keys are set up
  if (process.env.NODE_ENV !== "production") {
    return [{ name: "dev", key: DEV_API_KEY }];
  }
  return [];
}

function readKey(request) {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (match) return match[1].trim();
  // x-device-api-key is the header the Android app sends (see /metrics/play-log)
  return (
    request.headers.get("x-api-key") ||
    request.headers.get("x-device-api-key") ||
    ""
  ).trim();
}

// Returns { name } of the matching key, or throws a 401 / 503 ApiError.
export function requireApiKey(request) {
  const keys = getConfiguredKeys();
  if (!keys.length) {
    throw new ApiError(
      503,
      "api_not_configured",
      "The API has no keys configured. Set INGEST_API_KEYS on the server.",
    );
  }
  const given = readKey(request);
  if (!given) {
    throw new ApiError(
      401,
      "unauthorized",
      "Missing API key. Send it as 'Authorization: Bearer <key>', 'X-API-Key: <key>' or 'x-device-api-key: <key>'.",
    );
  }
  // Compare hashes so every comparison takes the same time
  const givenHash = sha256(given);
  let found = null;
  for (const k of keys) {
    if (timingSafeEqual(givenHash, sha256(k.key)) && !found) found = k;
  }
  if (!found) throw new ApiError(401, "unauthorized", "Invalid API key.");
  return { name: found.name };
}
