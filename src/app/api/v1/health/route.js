// GET /api/v1/health  Public liveness check (no API key, no data)
import { API_VERSION, handler } from "@/lib/api/http";

export const GET = handler(async () => ({
  body: { ok: true, version: API_VERSION, time: new Date().toISOString() },
}));
