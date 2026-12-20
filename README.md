# Platinum Link

Admin dashboard for Platinum Karaoke: which songs are played, by whom, and how often. Built with Next.js 16 (App Router), React 19, Tailwind 4 and Recharts.

The dashboard shows data it **receives through an API**. The Android app sends a log for every song played to `POST /metrics/play-log` (the format agreed with the Korea team); the song catalogue, singer names and batches go to `/api/v1`. The admin pages chart whatever has arrived.

- **[docs/Platinum-Link-Documentation.docx](docs/Platinum-Link-Documentation.docx)**: the full documentation as a Word document (running the dashboard, the API guide, server setup, checking the data connection)
- **[docs/API.md](docs/API.md)**: the API guide (endpoints, fields, errors, examples, go-live checklist)
- **[docs/openapi.yaml](docs/openapi.yaml)**: the same endpoints as an OpenAPI file for Postman / Swagger

## Run it locally

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000 and sign in with one of the demo accounts listed at the top of `src/lib/auth/accounts.js`.

The dashboard starts empty. Fill it with sample data through the API:

```bash
npm run api:test          # sends 12 songs, 6 users and 200 plays to http://localhost:3000
```

Then press the refresh button in the dashboard header.

Prefer the old built-in demo data? Set `DATA_SOURCE=mock` in `.env.local` and restart.

## Commands

| Command                                                   | What it does                             |
| --------------------------------------------------------- | ---------------------------------------- |
| `npm run dev`                                             | Development server                       |
| `npm run build` then `npm start`                          | Production server (dashboard + API)      |
| `npm run lint`                                            | ESLint                                   |
| `npm run api:key -- <name>`                               | Create an API key for a sender           |
| `npm run api:test -- --url <url> --key <key> --plays 300` | Send sample data to a server             |
| `node scripts/hash-password.mjs "<password>"`             | Hash an admin password for `accounts.js` |

## Settings

All in `.env.local` (see `.env.example` for comments):

| Variable             | Default      | Purpose                                                                  |
| -------------------- | ------------ | ------------------------------------------------------------------------ |
| `AUTH_SECRET`        | dev fallback | Signs the admin session cookie. Required in production (32+ characters). |
| `INGEST_API_KEYS`    | dev key      | API keys as `name:key,name:key`. Required in production.                 |
| `DATA_SOURCE`        | `live`       | `live` = data received through the API, `mock` = built-in demo data      |
| `DATA_DIR`           | `./data`     | Where received data is stored                                            |
| `ADMIN_HISTORY_DAYS` | `800`        | Days of plays the admin pages load (`0` = all)                           |
| `TZ`                 | system       | Time zone for "today", weeks and months, e.g. `Asia/Singapore`           |

## How it fits together

```
Android app                    other systems
      │  POST /metrics/play-log      │  POST /api/v1/plays, /songs, /users
      ▼          (API key)           ▼          (API key)
src/app/metrics/play-log/route.js    src/app/api/v1/*/route.js
                 check the key, validate, answer in JSON
      ▼
src/lib/store                  saves to DATA_DIR (songs.json, users.json, plays.ndjson,
                               and song-groups.json from the Settings page)
      ▲
src/app/admin/layout.js        on each page load: reads the store (or demo data)
      ▼
src/app/admin/_data-context    hands the data to every admin page (useAdminData)
      ▼
dashboard, songs, artists, users, settings pages
```

```
src/
  proxy.js                     sign-in guard for /, /login and /admin (the API is not behind it)
  app/
    metrics/play-log/          POST: one play log from the Android app (Korea team's spec)
    api/v1/                    the data API
      plays/ songs/ users/     POST to send, GET to read back
      stats/ health/           totals, liveness
    admin/                     the dashboard pages
      layout.js                loads user + data on the server
      _shell.jsx               sidebar, header, refresh button
      _data-context.jsx        useAdminData(): data + analytics for pages
      _songs.jsx               groups versions of the same song
      _grouping-history.jsx    wording of history entries, unread tracking for the bell
      settings/                song grouping: page.jsx, actions.js (saving)
    login/                     sign-in page and actions
  lib/
    api/                       auth (API keys), http helpers, validation
    store/                     storage; index.js is the one place to swap in a database
    admin/
      load.js                  builds what the admin pages receive
      dataset.js               packs / unpacks that data
      analytics.js             totals, top songs, per-artist and per-user stats
      song-groups.js           grouping rules: automatic, manual, suggestions
      grouping-store.js        reads / saves the manual groups
      mock-data.js             demo data for DATA_SOURCE=mock
    auth/                      admin accounts, roles, session cookie
scripts/
  generate-api-key.mjs  send-test-data.mjs  hash-password.mjs
docs/
  Platinum-Link-Documentation.docx  API.md  openapi.yaml
```

### Using the data in a page

```jsx
"use client";
import { useAdminData } from "../_data-context";

export default function Example() {
   const { PLAYBACK, SONGS, USERS, getTopSongs } = useAdminData();
   const top = getTopSongs(PLAYBACK, 10);
   // ...
}
```

`useAdminData()` returns the songs, users and plays, lookup maps (`SONG_BY_NUMBER`, `USER_BY_ID`, `PLAYS_BY_SONG`, `PLAYS_BY_USER`, `SONGS_BY_ARTIST`), the song groups (`SONG_GROUPS`, `GROUP_BY_NUMBER`), the analytics helpers (`getTopSongs`, `getArtistStats`, `getUserStats`, ...), the time the data was loaded (`NOW`) and `META` (source, totals, last received).

### Song grouping

Songs with the same title and artist (ignoring case and extra spaces) are always counted as one song. On **Settings**, a Super Admin can also group songs the automatic rule misses:

- **Suggestions** lists likely matches: titles that differ only by apostrophes, spaces or punctuation, titles a typo apart or with a note in brackets, and the same title by another artist (a cover or revival). Untick the ones that don't belong and press Group these; it asks you to confirm, listing the songs and the name the group will get. Or mark the suggestion "not the same song" so it isn't offered again; that asks you to confirm too.
- **All songs** lets you tick any songs and group them, whatever their titles. Every row that holds more than one song number has an **Ungroup** button.
- **Your groups** is where a group is renamed, a song taken out, or the group undone. It also lists the automatic groups you ungrouped, with **Group again**.

**Ungroup** works on any group, and is also on the page of a song with several versions (Songs → click the row). It always asks first, listing the songs with their title and artist. With three or more songs you tick the ones to take out (none are ticked to start with) and the rest stay grouped. A group made by hand goes back to how it was; an automatic group is split so each song number counts as its own song.

**History and notifications.** Every group and ungroup is recorded with who did it and when. The **History** tab on Settings lists the newest 200 changes, and the bell in the header shows the latest ones to every admin, with a count of the changes made by someone else since they last opened it. Open pages check for new changes once a minute, so the numbers regroup and the bell updates without a reload.

A group is one row on the Dashboard and Songs pages with its plays added together, and counts once in "Unique Songs". Artist totals are not changed. The groups are saved in `song-groups.json` in `DATA_DIR`; with `DATA_SOURCE=mock` they are kept in memory only. Who may open the page and change groups is set in `src/lib/auth/roles.js` (`/admin/settings` and `manageSongGroups`).

## Deploying

Use a host that runs a normal Node server with a disk that persists (VPS, Docker with a volume, a PC at the venue). Received data is stored in files, which **does not work on serverless hosts like Vercel** unless you replace the store with a database; see "Storage" in [docs/API.md](docs/API.md).

Before going live, work through the checklist at the end of [docs/API.md](docs/API.md). In particular: set `AUTH_SECRET` and `INGEST_API_KEYS`, and replace the demo admin passwords in `src/lib/auth/accounts.js`.
