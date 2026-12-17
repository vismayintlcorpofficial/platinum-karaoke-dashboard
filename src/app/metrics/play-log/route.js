// POST /metrics/play-log
// Receives one playback completion log from the Android app.
// Request and response follow the Korea team's API spec ("Task 2: Play Log
// Metrics Pipeline"): snake_case fields, the key in x-device-api-key,
// { success, log_id, timestamp } back. Full reference: docs/API.md.
import { randomUUID } from "node:crypto";
import { requireApiKey } from "@/lib/api/auth";
import { ApiError, readJson } from "@/lib/api/http";
import { normalizePlayLog } from "@/lib/api/validate";
import { insertPlays } from "@/lib/store";

const MAX_BODY_BYTES = 64 * 1024; // one log is a few hundred bytes

// "2026-10-13T10:00:01Z" (no milliseconds, as in the spec)
function timestamp(date = new Date()) {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function reply(body, status, requestId) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Request-Id": requestId,
    },
  });
}

function fail(status, errorCode, message, requestId, extra) {
  return reply({ success: false, error_code: errorCode, message, ...extra }, status, requestId);
}

export async function POST(request) {
  const requestId = request.headers.get("x-request-id") || randomUUID();
  try {
    let key;
    try {
      key = requireApiKey(request);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        return fail(401, "INVALID_API_KEY", "Unauthorized request. Check x-device-api-key.", requestId);
      }
      throw err;
    }

    const body = await readJson(request, MAX_BODY_BYTES);
    const result = normalizePlayLog(body);
    if (result.errors) {
      const first = result.errors[0];
      return fail(
        400,
        "VALIDATION_ERROR",
        `Invalid play log: ${[first.field, first.message].filter(Boolean).join(" ")}.`,
        requestId,
        { errors: result.errors },
      );
    }

    const stored = await insertPlays([result.value], { source: key.name });
    // 201 for a new log. 200 when this exact log was received before
    // (the app retried): nothing is stored twice and the id is the same.
    const isNew = stored.accepted.length === 1;
    return reply(
      { success: true, log_id: result.value.id, timestamp: timestamp() },
      isNew ? 201 : 200,
      requestId,
    );
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.status, err.code.toUpperCase(), err.message, requestId);
    }
    console.error(`[api] POST /metrics/play-log failed (${requestId})`, err);
    return fail(500, "INTERNAL_ERROR", "Something went wrong on the server.", requestId);
  }
}
