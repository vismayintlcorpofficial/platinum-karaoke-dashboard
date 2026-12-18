# Platinum Link Data API

Version 1.

This API is how data reaches the Platinum Link dashboard: every song that gets played, the song catalogue, and the singers. The dashboard shows whatever has been received.

There are two ways in, and both feed the same store:

| Path | Who calls it | What for |
|---|---|---|
| `POST /metrics/play-log` | The Android app | One playback log per request, in the format of the Korea team's spec |
| `/api/v1/...` | Back-office systems, scripts | Batches of plays, the song catalogue, singer names, reading data back |

- [Quick start](#quick-start)
- [Authentication](#authentication)
- [Conventions](#conventions)
- [Endpoints](#endpoints)
  - [POST /metrics/play-log](#post-metricsplay-log) (what the Android app calls)
  - [POST /plays](#post-apiv1plays) (batches)
  - [POST /songs](#post-apiv1songs)
  - [POST /users](#post-apiv1users)
  - [GET /plays](#get-apiv1plays), [GET /songs](#get-apiv1songs), [GET /users](#get-apiv1users)
  - [GET /stats](#get-apiv1stats), [GET /health](#get-apiv1health)
- [Errors](#errors)
- [Retries and duplicates](#retries-and-duplicates)
- [Recommended integration](#recommended-integration)
- [Code examples](#code-examples)
- [Server setup](#server-setup)
- [Storage](#storage)
- [Security](#security)
- [Go-live checklist](#go-live-checklist)
- [Known limitations](#known-limitations)

A machine-readable version of the endpoints is in [`openapi.yaml`](./openapi.yaml) (import it into Postman, Insomnia or Swagger UI).

---

## Quick start

1. On the server, create a key and set it:

   ```bash
   node scripts/generate-api-key.mjs orchard
   # add the printed line to .env.local:
   # INGEST_API_KEYS="orchard:pk_..."
   ```

2. Send a play:

   ```bash
   curl -X POST https://YOUR-HOST/api/v1/plays \
     -H "Authorization: Bearer pk_..." \
     -H "Content-Type: application/json" \
     -d '{
       "id": "room3-000123",
       "songNumber": "1050",
       "userId": "USER-00001",
       "playedAt": "2026-11-26T21:15:00+08:00"
     }'
   ```

   ```json
   {
     "received": 1,
     "accepted": 1,
     "duplicates": 0,
     "rejected": [],
     "ids": ["room3-000123"],
     "duplicateIds": [],
     "songsCreated": 0,
     "usersCreated": 0
   }
   ```

3. Open the dashboard and press the refresh button in the header. The play is there.

The Android app uses its own endpoint and header instead, see [POST /metrics/play-log](#post-metricsplay-log):

```bash
curl -X POST https://YOUR-HOST/metrics/play-log \
  -H "x-device-api-key: pk_..." \
  -H "Content-Type: application/json" \
  -d '{
    "user_id": "us-east-1:a1b2c3d4-e5f6-7890-1234-56789abcdef0",
    "played_at": "2026-10-13T10:00:00Z",
    "song_number": "12345",
    "song_title": "Shape of You",
    "artist": "Ed Sheeran",
    "play_count": 1,
    "device_id": "DEV-KARAOKE-001"
  }'
```

To fill a fresh installation with sample data in one go:

```bash
node scripts/send-test-data.mjs --url http://localhost:3000 --key pk_... --plays 300
```

---

## Authentication

Every endpoint except `GET /health` needs an API key. Send it in any one of these headers:

```
Authorization: Bearer <key>
```

```
X-API-Key: <key>
```

```
x-device-api-key: <key>
```

The Android app uses `x-device-api-key`. All three work on every endpoint and check the same list of keys.

Keys are set on the server in `INGEST_API_KEYS`, comma separated. Give each one a name; the name is stored with every play it sends (the `source` field), so you can tell venues or machines apart:

```
INGEST_API_KEYS="orchard:pk_3f9c...,bugis:pk_a81d..."
```

- Keys shorter than 24 characters are ignored.
- To rotate a key, add the new one, switch the sender over, then remove the old one. Restart the server after changing the variable.
- In development (`npm run dev`) with `INGEST_API_KEYS` empty, the key `dev-ingest-key-change-me` works. In production with no keys set, the API answers `503 api_not_configured`.

| Situation | Status | `error.code` |
|---|---|---|
| No key sent | 401 | `unauthorized` |
| Key not recognised | 401 | `unauthorized` |
| Server has no keys configured (production) | 503 | `api_not_configured` |

---

## Conventions

- **JSON only.** Requests with a body must send `Content-Type: application/json`. Responses are always JSON.
- **Batches.** Every `POST` accepts a single object, an array, or a wrapper object (`{ "plays": [...] }`, `{ "songs": [...] }`, `{ "users": [...] }`).
- **Partial success.** Items are checked one by one. Valid items are stored; invalid ones are listed in `rejected` with their position (`index`, starting at 0) and the reason. The request only fails as a whole (422) when no item was valid.
- **Text is tidied.** Leading/trailing spaces are removed and repeated spaces collapsed.
- **Times are stored in UTC.** Send them with a time zone so there is nothing to guess.
- **Response headers.** `X-Request-Id` (your own value if you sent one, otherwise generated; quote it when reporting a problem), `X-API-Version: 1`, `Cache-Control: no-store`.

### Limits

| Limit | Value |
|---|---|
| Request body | 5 MB |
| Plays per request | 1,000 |
| Songs per request | 5,000 |
| Users per request | 5,000 |

There is no rate limit built in. See [Security](#security).

---

## Endpoints

### POST /metrics/play-log

Receives one playback completion log from the Android app. Request, success response and the 401 response are exactly as in the Korea team's spec ("Task 2: Play Log Metrics Pipeline"). Note the path has no `/api/v1` in front.

#### Headers

```
Content-Type: application/json
x-device-api-key: <key>
```

#### Request body

| Field | Type | Required | Rules |
|---|---|---|---|
| `user_id` | string | yes for signed-in users | The Cognito id, e.g. `us-east-1:a1b2c3d4-...`. Up to 64 characters: letters, digits, `.` `_` `:` `@` `-`. Guests send `"GUEST"` or an anonymous UUID. Left out, it is treated as `"GUEST"`. |
| `played_at` | string | yes | ISO 8601 with a time zone, e.g. `2026-10-13T10:00:00Z`. Not more than 5 minutes in the future, not before the year 2000. |
| `song_number` | string or number | yes | 1 to 32 characters: letters, digits, `.` `_` `-` |
| `song_title` | string | expected | Up to 200 characters |
| `artist` | string | expected | Up to 200 characters |
| `play_count` | number | no | Whole number from 1 to 1000. Left out = 1. The log counts as this many plays on the dashboard. |
| `device_id` | string | no | Up to 64 characters |

```json
{
  "user_id": "us-east-1:a1b2c3d4-e5f6-7890-1234-56789abcdef0",
  "played_at": "2026-10-13T10:00:00Z",
  "song_number": "12345",
  "song_title": "Shape of You",
  "artist": "Ed Sheeran",
  "play_count": 1,
  "device_id": "DEV-KARAOKE-001"
}
```

One log per request. To send many at once, use [POST /api/v1/plays](#post-apiv1plays).

#### Response

`201 Created` for a new log, `200 OK` when the same log was already received:

```json
{
  "success": true,
  "log_id": "log_5f0c1e7a9b2d4c3e8a6f1b0d9e7c5a31",
  "timestamp": "2026-10-13T10:00:01Z"
}
```

`timestamp` is the server's time when it answered.

**Retries are safe.** The app sends no id of its own, so `log_id` is worked out from `device_id` + `user_id` + `song_number` + `played_at`. Sending the same log again returns `200` with the same `log_id` and stores nothing new. The app can therefore retry after a timeout or a `5xx` without counting a play twice.

#### Errors

All errors use the spec's shape. `401` is word for word as specified:

```json
{
  "success": false,
  "error_code": "INVALID_API_KEY",
  "message": "Unauthorized request. Check x-device-api-key."
}
```

The spec defines only the 401. The other cases follow the same shape:

| Status | `error_code` | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR` | A field is missing or wrong. An extra `errors` list names each one: `[{ "field": "played_at", "message": "is required" }]` |
| 400 | `INVALID_JSON` | Body is empty or not valid JSON |
| 401 | `INVALID_API_KEY` | Key missing or wrong |
| 413 | `PAYLOAD_TOO_LARGE` | Body over 64 KB |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | `Content-Type` is not `application/json` |
| 500 | `INTERNAL_ERROR` | Server problem; retry later |
| 503 | `API_NOT_CONFIGURED` | Server has no API keys set |

#### What the dashboard does with a log

- **Song.** The first log for a `song_number` adds the song to the catalogue with its `song_title` and `artist`. Later logs never change it; to correct a title, use `POST /api/v1/songs`. A log without title or artist shows as "Song #12345" by "Unknown artist".
- **Track type.** The spec has no track type (MIDI, Train, ...), so the Type column stays empty for songs that only arrive this way, until the type is sent through `POST /api/v1/songs`.
- **Singer.** The spec carries only `user_id`, so the Users page shows the id as the name. To show real names, send them through `POST /api/v1/users` with the same id. `"GUEST"` shows as "Guest"; each anonymous UUID shows as its own user.

#### How a log is stored

Every field of the spec's `play_logs` table is kept. `GET /api/v1/plays` returns them under these names:

| Spec column | Stored as | Note |
|---|---|---|
| `log_id` | `id` | |
| `user_id` | `userId` | |
| `played_at` | `playedAt` | Converted to UTC |
| `song_number` | `songNumber` | |
| `song_title` | `songTitle` | As sent with this log |
| `artist` | `artist` | As sent with this log |
| `play_count` | `playCount` | |
| `device_id` | `deviceId` | |
| `created_at` | `receivedAt` | Set by the server |
| | `source` | Name of the API key that sent it |

The spec names DynamoDB or PostgreSQL for this table. This project currently keeps it in files; see [Storage](#storage) for how to move to a database.

---

### POST /api/v1/plays

Records one or more song plays in one request. Use it for batches, imports and back-office systems; the Android app uses [POST /metrics/play-log](#post-metricsplay-log).

#### Fields

| Field | Type | Required | Rules |
|---|---|---|---|
| `songNumber` | string or number | yes | 1 to 32 characters: letters, digits, `.` `_` `-`. `1050` and `"1050"` are the same. |
| `playedAt` | string or number | yes | When the song started. ISO 8601 **with a time zone**, e.g. `2026-11-26T21:15:00+08:00` or `2026-11-26T13:15:00Z`. Unix time is accepted too (seconds or milliseconds). Not more than 5 minutes in the future, not before the year 2000. |
| `id` | string | recommended | Your own unique id for this play, up to 100 characters: letters, digits, `.` `_` `:` `-`. Used to ignore duplicates. See [Retries and duplicates](#retries-and-duplicates). |
| `userId` | string | no | Who sang. Up to 64 characters: letters, digits, `.` `_` `:` `@` `-`. Left out, the play is counted under the user `GUEST` ("Guest"). |
| `userName` | string | no | Up to 120 characters. Used to create the user if `userId` is new. Never changes an existing user's name (use `POST /users` for that). |
| `deviceId` | string | no | Which machine sent it. Up to 64 characters. Stored, not shown yet. |
| `room` | string | no | Room or area. Up to 64 characters. Stored, not shown yet. |
| `title`, `artist` | string | no | Up to 200 characters each. If the song number is not in the catalogue yet and **both** are present, the song is added. Never changes an existing song (use `POST /songs` for that). |
| `type` | string | no | Track type, see [song types](#song-types). Only used together with `title` and `artist`. |

`title`, `artist` and `type` may also be nested under `song`:

```json
{ "songNumber": "9001", "playedAt": "2026-11-26T21:15:00+08:00",
  "song": { "title": "Perfect", "artist": "Ed Sheeran", "type": "MIDI" } }
```

#### Request

```json
{
  "plays": [
    {
      "id": "room3-000123",
      "songNumber": "1050",
      "userId": "USER-00001",
      "playedAt": "2026-11-26T21:15:00+08:00",
      "room": "Room 3",
      "deviceId": "room-3-pc"
    },
    {
      "id": "room3-000124",
      "songNumber": "9001",
      "userId": "USER-00042",
      "userName": "Maria Green",
      "playedAt": "2026-11-26T21:19:40+08:00",
      "title": "Perfect",
      "artist": "Ed Sheeran",
      "type": "MIDI"
    }
  ]
}
```

#### Response `200`

```json
{
  "received": 2,
  "accepted": 2,
  "duplicates": 0,
  "rejected": [],
  "ids": ["room3-000123", "room3-000124"],
  "duplicateIds": [],
  "songsCreated": 1,
  "usersCreated": 1
}
```

| Field | Meaning |
|---|---|
| `received` | Items in the request |
| `accepted` | New plays stored |
| `duplicates` | Valid plays whose `id` was already stored (skipped) |
| `rejected` | Invalid items: `[{ "index": 1, "errors": [{ "field": "playedAt", "message": "is required" }] }]` |
| `ids` | Ids of the accepted plays, in order |
| `duplicateIds` | Ids of the skipped plays |
| `songsCreated`, `usersCreated` | Songs and users added from details carried by the plays |

`received = accepted + duplicates + rejected.length`.

A request where everything was a duplicate still returns `200` (it was already stored, nothing to fix). A request where **nothing** was valid returns `422 validation_failed` with the same `rejected` list under `error.details`.

#### What if the song or user is unknown?

The play is stored and counted either way.

- Unknown song with `title` + `artist` on the play: the song is added to the catalogue.
- Unknown song without them: the dashboard shows it as "Song #9001" by "Unknown artist" until the song arrives through `POST /songs`. Nothing needs to be re-sent.
- Unknown user with `userName`: the user is added. Without it, the dashboard shows the id as the name.

---

### POST /api/v1/songs

Adds or updates songs in the catalogue. Send the full catalogue once, then again whenever it changes. Sending a song that is already identical does nothing.

| Field | Type | Required | Rules |
|---|---|---|---|
| `songNumber` | string or number | yes | 1 to 32 characters: letters, digits, `.` `_` `-`. This is the key. |
| `title` | string | yes | Up to 200 characters |
| `artist` | string | yes | Up to 200 characters |
| `type` | string | no | See [song types](#song-types). Left out on an update, the stored type is kept. |

```json
{
  "songs": [
    { "songNumber": "1050", "title": "Bohemian Rhapsody", "artist": "Queen", "type": "MIDI" },
    { "songNumber": "5001", "title": "Bohemian Rhapsody", "artist": "Queen", "type": "Chorus" }
  ]
}
```

Response `200`:

```json
{ "received": 2, "created": 2, "updated": 0, "unchanged": 0, "rejected": [] }
```

If a song number appears more than once in one request, the last one wins.

#### Song types

`MIDI`, `Train`, `Chorus`, `RS`, `PRS`. Case does not matter (`midi` is stored as `MIDI`). Any other value up to 20 characters is kept as sent and shown with a plain grey badge.

#### The same song under several numbers

The dashboard groups songs whose title **and** artist match (ignoring case and extra spaces) into one row with a "versions" tag, as in the example above. Nothing special is needed in the API: just send each number as its own song.

Titles written differently ("Dont Stop Believin" / "Don't Stop Believin'" / "Don't Stop Believing") and the same song by another artist stay separate until a Super Admin groups them on the **Settings** page of the dashboard. That page suggests likely matches and also lets any songs be grouped by hand. The groups are stored on the server (see [Storage](#storage)), never sent through the API, and a song number that arrives later with a title and artist already in a group joins it by itself.

---

### POST /api/v1/users

Adds or updates singers / customers. These are the people shown on the Users page, not the admin logins.

| Field | Type | Required | Rules |
|---|---|---|---|
| `id` | string | yes | Up to 64 characters: letters, digits, `.` `_` `:` `@` `-`. Must match the `userId` sent with plays. |
| `name` | string | yes | Up to 120 characters |

```json
{ "users": [ { "id": "USER-00001", "name": "John Smith" } ] }
```

Response `200`:

```json
{ "received": 1, "created": 1, "updated": 0, "unchanged": 0, "rejected": [] }
```

---

### GET /api/v1/plays

Reads stored plays, newest first. Meant for checking an integration, not for bulk export.

| Query | Meaning |
|---|---|
| `limit` | 1 to 1000, default 100 |
| `from`, `to` | Only plays whose `playedAt` is inside this range (inclusive). ISO 8601, e.g. `2026-11-01T00:00:00+08:00`. |
| `songNumber` | Only this song number |
| `userId` | Only this user |

```bash
curl "https://YOUR-HOST/api/v1/plays?limit=2&songNumber=1050" -H "Authorization: Bearer pk_..."
```

```json
{
  "count": 2,
  "plays": [
    {
      "id": "room3-000123",
      "songNumber": "1050",
      "userId": "USER-00001",
      "playedAt": "2026-11-26T13:15:00.000Z",
      "receivedAt": "2026-11-27T01:51:00.134Z",
      "deviceId": "room-3-pc",
      "room": "Room 3",
      "source": "orchard"
    }
  ]
}
```

`playedAt` comes back in UTC. `receivedAt` is when the server stored it. `source` is the name of the API key that sent it. Plays that came through `/metrics/play-log` also carry `playCount`, `songTitle` and `artist`.

### GET /api/v1/songs

Returns the whole catalogue, ordered by song number: `{ "count": 86, "songs": [{ "songNumber", "title", "artist", "type", "createdAt", "updatedAt" }] }`.

### GET /api/v1/users

Returns every user, ordered by id: `{ "count": 49, "users": [{ "id", "name", "createdAt", "updatedAt" }] }`.

### GET /api/v1/stats

Totals, and when data last arrived. Handy for a "is it still sending?" monitor.

```json
{
  "driver": "file",
  "songs": 86,
  "users": 49,
  "plays": 4086,
  "logs": 4086,
  "lastPlayedAt": "2026-11-27T01:47:12.000Z",
  "lastReceivedAt": "2026-11-27T01:48:03.512Z",
  "authenticatedAs": "orchard"
}
```

`logs` is the number of stored records. `plays` adds up their `play_count`, so the two differ only if the app sends logs with `play_count` above 1.

### GET /api/v1/health

No API key needed. Returns nothing sensitive. Use it for uptime checks.

```json
{ "ok": true, "version": "1", "time": "2026-11-27T01:51:00.492Z" }
```

---

## Errors

This section is about the `/api/v1` endpoints. `POST /metrics/play-log` has its own error shape, described [with that endpoint](#post-metricsplay-log).

Every error has the same shape:

```json
{
  "error": {
    "code": "validation_failed",
    "message": "No item in the request was valid.",
    "details": {
      "rejected": [
        { "index": 0, "errors": [ { "field": "playedAt", "message": "is required" } ] }
      ]
    }
  }
}
```

`details` is only present where it adds something.

| Status | `code` | Meaning | What to do |
|---|---|---|---|
| 400 | `invalid_json` | Body is empty or not valid JSON | Fix the request |
| 400 | `invalid_body` | Body is not an object or array | Fix the request |
| 400 | `empty_batch` | The list has no items | Don't send empty batches |
| 400 | `invalid_query` | A query parameter on a `GET` is wrong | Fix the request |
| 401 | `unauthorized` | Key missing or wrong | Check the key |
| 413 | `payload_too_large` | Body over 5 MB | Send smaller batches |
| 413 | `batch_too_large` | Too many items | Send smaller batches |
| 415 | `unsupported_media_type` | `Content-Type` is not `application/json` | Add the header |
| 422 | `validation_failed` | No item was valid | Read `details.rejected`, fix the data |
| 500 | `internal_error` | Server problem | Retry later; report the `X-Request-Id` |
| 503 | `api_not_configured` | Server has no API keys set | Set `INGEST_API_KEYS` |

A method an endpoint does not support (for example `DELETE /api/v1/plays`) returns `405` from the web framework without a JSON body.

---

## Retries and duplicates

Networks fail. The API is built so a sender can always retry safely.

- **Send an `id` with every play.** Anything unique on your side works: a database row id, `"<device>-<counter>"`, a UUID. If the same `id` arrives again, it is counted once.
- **No `id`?** The server makes one from `deviceId` + `userId` + `songNumber` + `playedAt`. A retried request with exactly the same values is still counted once. Two different plays would only collide if the same user started the same song on the same device in the same second.
- **Retry** on a network error, a timeout, or any `5xx`, with a growing delay (for example 5 s, 30 s, 2 min, then every 10 min). Send the same items with the same ids.
- **Don't retry** `400`, `413`, `415` or `422` unchanged. They will fail the same way.
- **Offline machines** can queue plays and send them later in batches. `playedAt` is what places a play on the charts, not the time it arrived.

`POST /songs` and `POST /users` are naturally safe to repeat: the same data twice changes nothing.

---

## Recommended integration

The Android app only needs step 3, through `POST /metrics/play-log`. Steps 1 and 2 are what give the dashboard track types and singer names, which the app's log does not carry.

1. **Once, and whenever the catalogue changes:** `POST /songs` with all songs (5,000 per request).
2. **When a singer registers or is renamed:** `POST /users`. Or skip this and send `userName` with the plays.
3. **Every time a song is played:** the Android app sends `POST /metrics/play-log`. Other senders use `POST /plays` with one play. Or collect plays locally and send a batch every minute or so; this is kinder to slow connections and makes offline queuing simple.
4. **Monitoring:** poll `GET /health` for uptime and `GET /stats` to alarm when `lastReceivedAt` gets old.

Clock check: a play dated more than 5 minutes in the future is rejected, so machines need a roughly correct clock (NTP).

---

## Code examples

### JavaScript (Node 18+, or any `fetch`)

```js
const API = "https://YOUR-HOST/api/v1";
const KEY = process.env.PLATINUM_API_KEY;

async function sendPlays(plays) {
  const res = await fetch(`${API}/plays`, {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ plays }),
  });
  const data = await res.json();
  if (res.status >= 500) throw new Error("retry later");       // retry with backoff
  if (!res.ok) throw new Error(`${data.error.code}: ${data.error.message}`); // fix, don't retry
  if (data.rejected.length) console.warn("Rejected plays:", data.rejected);
  return data;
}

await sendPlays([
  { id: "room3-000123", songNumber: "1050", userId: "USER-00001", playedAt: new Date().toISOString() },
]);
```

### Python

```python
import os, requests
from datetime import datetime, timezone

API = "https://YOUR-HOST/api/v1"
HEADERS = {"Authorization": f"Bearer {os.environ['PLATINUM_API_KEY']}"}

def send_plays(plays):
    r = requests.post(f"{API}/plays", json={"plays": plays}, headers=HEADERS, timeout=15)
    if r.status_code >= 500:
        raise RuntimeError("retry later")
    data = r.json()
    if not r.ok:
        raise ValueError(f"{data['error']['code']}: {data['error']['message']}")
    return data

send_plays([{
    "id": "room3-000123",
    "songNumber": "1050",
    "userId": "USER-00001",
    "playedAt": datetime.now(timezone.utc).isoformat(),
}])
```

### C#

```csharp
using System.Net.Http.Headers;
using System.Net.Http.Json;

var http = new HttpClient { BaseAddress = new Uri("https://YOUR-HOST/api/v1/") };
http.DefaultRequestHeaders.Authorization =
    new AuthenticationHeaderValue("Bearer", Environment.GetEnvironmentVariable("PLATINUM_API_KEY"));

var response = await http.PostAsJsonAsync("plays", new {
    plays = new[] {
        new { id = "room3-000123", songNumber = "1050", userId = "USER-00001",
              playedAt = DateTimeOffset.Now.ToString("o") }
    }
});
Console.WriteLine(await response.Content.ReadAsStringAsync());
```

---

## Server setup

Environment variables (copy `.env.example` to `.env.local`):

| Variable | Default | Purpose |
|---|---|---|
| `INGEST_API_KEYS` | none | API keys, `name:key` separated by commas. Required in production. |
| `DATA_SOURCE` | `live` | `live` shows data received through this API. `mock` shows the built-in demo data. |
| `DATA_DIR` | `./data` | Folder where received data is kept. Must be writable and must survive restarts. |
| `ADMIN_HISTORY_DAYS` | `800` | Days of plays sent to the admin pages. `0` = everything. |
| `TZ` | system | Time zone the server uses for "today", weeks and months, e.g. `Asia/Singapore`. Set it to the venue's time zone, ideally where the server process is started (systemd, Docker, PM2). |
| `AUTH_SECRET` | none | Signs the admin login cookie. Required in production, 32+ characters. Not related to the API keys. |

Run it:

```bash
npm install
npm run build
npm start          # serves the dashboard and the API on port 3000
```

### How the dashboard gets the data

```
machines ── POST /api/v1/plays ──▶ validation ──▶ store (DATA_DIR)
                                                      │
admin opens a page ──▶ server loads songs, users, plays ──▶ browser draws charts and tables
```

The admin pages load the data when the page is opened. The **refresh button in the header** loads it again without leaving the page. The badge next to it says "Live data" or "Demo data". For totals and when the last play arrived, call `GET /api/v1/stats`.

---

## Storage

Received data is kept in three files in `DATA_DIR`:

| File | Content |
|---|---|
| `songs.json` | The catalogue |
| `users.json` | The singers |
| `plays.ndjson` | One play per line, only ever appended to |

A fourth file is written by the dashboard, not by the API:

| File | Content |
|---|---|
| `song-groups.json` | Song groups made on the Settings page, the song numbers taken out of an automatic group with "Ungroup", the suggestions marked "not the same song", and the history of who grouped or ungrouped what (newest 200). Deleting it puts all grouping back to automatic and clears the history; plays are not affected. |

This needs no database and is fine for one server (a VPS, a mini PC at the venue, Docker with a volume).

- **Backup:** copy the folder. **Reset:** stop the server and delete the files.
- **It does not work on serverless hosting** such as Vercel or Netlify. Their disk is read-only or wiped between requests, so received data would be lost. Use a normal Node server, or a database (next point).
- **Moving to a database:** everything goes through `src/lib/store/index.js`. Write one file that exports the same ten functions (`upsertSongs`, `upsertUsers`, `insertPlays`, `listSongs`, `listUsers`, `listPlays`, `getSnapshot`, `getStats`, and `getSongGrouping`, `updateSongGrouping` for the Settings page; the signatures are listed at the top of that file) and change the single export line. No route or page needs to change.
- **Size:** the admin pages currently work out their charts in the browser from the raw plays. That is comfortable up to roughly a few hundred thousand plays in the `ADMIN_HISTORY_DAYS` window. Well beyond that, lower `ADMIN_HISTORY_DAYS` or move the totals to the server.

---

## Security

- **Use HTTPS.** The key travels in a header; without TLS anyone on the network can read it.
- **One key per venue or machine**, so a leaked key can be removed without stopping the others.
- **Keep keys out of the code.** They belong in environment variables on both ends.
- **Rate limiting** is not built in. Put the app behind a reverse proxy (nginx, Caddy, Cloudflare) and limit `/api/v1/` there, for example 10 requests per second per address.
- **Browsers cannot call this API** from other sites (no CORS headers are sent). It is meant for machine-to-server calls, which keeps the key out of web pages.
- Keys can read back data (`GET` endpoints) as well as send it. There are no delete endpoints.

---

## Go-live checklist

- [ ] `AUTH_SECRET` set (32+ random characters)
- [ ] `INGEST_API_KEYS` set, one named key per sender
- [ ] The demo admin passwords in `src/lib/auth/accounts.js` replaced (`node scripts/hash-password.mjs "new-password"`)
- [ ] `DATA_SOURCE` is `live` (or unset)
- [ ] `DATA_DIR` points to a folder that survives deploys, and it is backed up
- [ ] `TZ` set to the venue's time zone
- [ ] HTTPS in front of the app
- [ ] `node scripts/send-test-data.mjs --url https://YOUR-HOST --key ...` succeeds against a test installation (not against production data, since test plays cannot be removed through the API)
- [ ] Sender retries on failure and sends an `id` with every play (the Android app's logs need no id)
- [ ] The Korea team has the host name and their API key, and has sent a test log to `/metrics/play-log`

---

## Known limitations

- Plays cannot be edited or deleted through the API. To remove test data, stop the server and delete the files in `DATA_DIR`.
- `room` and `deviceId` are stored but not shown on any page yet.
- Logs from the Android app carry no singer name and no track type, so those show as the user id and an empty Type until sent through `/api/v1/users` and `/api/v1/songs`.
- The dashboard does not update by itself; use the refresh button or reload the page.
- The notification bell in the header still shows placeholder content and is not connected to the data.
