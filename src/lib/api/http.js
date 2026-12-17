/* ------------------------------------------------------------------ */
/*  Small helpers shared by every /api/v1 route handler.               */
/*  Only standard Request / Response, no Next-specific imports.        */
/* ------------------------------------------------------------------ */
import { randomUUID } from "node:crypto";

export const API_VERSION = "1";
export const MAX_BODY_BYTES = 5 * 1024 * 1024; // 5 MB

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function json(data, status = 200, requestId) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-API-Version": API_VERSION,
  };
  if (requestId) headers["X-Request-Id"] = requestId;
  return new Response(JSON.stringify(data), { status, headers });
}

// Reads and parses a JSON body, with a size limit.
export async function readJson(request, maxBytes = MAX_BODY_BYTES) {
  const type = request.headers.get("content-type") || "";
  if (!/^application\/json\b/i.test(type)) {
    throw new ApiError(
      415,
      "unsupported_media_type",
      "Send the body as JSON with 'Content-Type: application/json'.",
    );
  }
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) {
    throw new ApiError(413, "payload_too_large", `Body is larger than ${maxBytes} bytes.`);
  }
  const text = await request.text();
  if (Buffer.byteLength(text) > maxBytes) {
    throw new ApiError(413, "payload_too_large", `Body is larger than ${maxBytes} bytes.`);
  }
  if (!text.trim()) throw new ApiError(400, "invalid_json", "The request body is empty.");
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "invalid_json", "The request body is not valid JSON.");
  }
}

// Wraps a route handler: adds a request id, turns errors into JSON.
export function handler(fn) {
  return async function wrapped(request, context) {
    const requestId = request.headers.get("x-request-id") || randomUUID();
    try {
      const { status = 200, body } = await fn(request, context, requestId);
      return json(body, status, requestId);
    } catch (err) {
      if (err instanceof ApiError) {
        const error = { code: err.code, message: err.message };
        if (err.details !== undefined) error.details = err.details;
        return json({ error }, err.status, requestId);
      }
      console.error(`[api] ${request.method} ${new URL(request.url).pathname} failed (${requestId})`, err);
      return json(
        { error: { code: "internal_error", message: "Something went wrong on the server." } },
        500,
        requestId,
      );
    }
  };
}

// Accepts [items], { [key]: [items] } or a single item object.
export function asBatch(body, key, maxItems) {
  let items;
  if (Array.isArray(body)) items = body;
  else if (body && typeof body === "object" && Array.isArray(body[key])) items = body[key];
  else if (body && typeof body === "object") items = [body];
  else {
    throw new ApiError(400, "invalid_body", `Send an object, an array, or { "${key}": [...] }.`);
  }
  if (!items.length) throw new ApiError(400, "empty_batch", `"${key}" is empty.`);
  if (items.length > maxItems) {
    throw new ApiError(413, "batch_too_large", `Send at most ${maxItems} ${key} per request.`);
  }
  return items;
}

// Splits validation results into good values and rejected entries.
export function partition(items, normalize) {
  const valid = [];
  const rejected = [];
  items.forEach((item, index) => {
    const result = normalize(item);
    if (result.errors) rejected.push({ index, errors: result.errors });
    else valid.push(result.value);
  });
  return { valid, rejected };
}

export function allRejected(rejected) {
  return new ApiError(
    422,
    "validation_failed",
    "No item in the request was valid.",
    { rejected },
  );
}
