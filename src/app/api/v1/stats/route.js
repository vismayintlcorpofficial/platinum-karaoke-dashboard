// GET /api/v1/stats  Totals and the time of the last received play
import { requireApiKey } from "@/lib/api/auth";
import { handler } from "@/lib/api/http";
import { getStats } from "@/lib/store";

export const GET = handler(async request => {
  const key = requireApiKey(request);
  const stats = await getStats();
  return { body: { ...stats, authenticatedAs: key.name } };
});
