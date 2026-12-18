/* ------------------------------------------------------------------ */
/*  Which data the admin pages show. SERVER ONLY (reads env).          */
/*                                                                     */
/*  DATA_SOURCE=live (default)  data received through /api/v1          */
/*  DATA_SOURCE=mock            built-in demo data, nothing stored     */
/* ------------------------------------------------------------------ */
export function getDataSource() {
  return (process.env.DATA_SOURCE || "live").trim().toLowerCase() === "mock"
    ? "mock"
    : "live";
}
