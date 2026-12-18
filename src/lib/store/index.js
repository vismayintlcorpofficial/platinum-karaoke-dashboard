/* ------------------------------------------------------------------ */
/*  Storage entry point. SERVER ONLY. Everything else imports from     */
/*  here, so moving to a database means writing one new driver file    */
/*  with the same exported functions and changing the line below.      */
/*                                                                     */
/*    upsertSongs(songs, opts)    -> { created, updated, unchanged }   */
/*    upsertUsers(users, opts)    -> { created, updated, unchanged }   */
/*    insertPlays(plays, {source})-> { accepted, duplicates,           */
/*                                     songsCreated, usersCreated }    */
/*    listSongs() / listUsers()   -> arrays                            */
/*    listPlays({ from, to, songNumber, userId, limit }) -> newest 1st */
/*    getSnapshot({ since })      -> { songs, users, plays }           */
/*    getStats()                  -> { driver, songs, users, plays,    */
/*                                     logs, lastPlayedAt,             */
/*                                     lastReceivedAt }                */
/*    getSongGrouping()           -> object or null (Settings page)   */
/*    updateSongGrouping(fn)      -> fn(current) returns what to store */
/*  A stored play may carry playCount (from /metrics/play-log): it     */
/*  then stands for that many plays. "plays" in getStats adds them up, */
/*  "logs" is the number of stored records.                            */
/* ------------------------------------------------------------------ */
export * from "./file-store";
