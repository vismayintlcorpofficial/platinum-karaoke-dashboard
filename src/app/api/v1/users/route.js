// POST /api/v1/users  Add or update singers / customers
// GET  /api/v1/users  List them
import { requireApiKey } from "@/lib/api/auth";
import { asBatch, allRejected, handler, partition, readJson } from "@/lib/api/http";
import { normalizeUser } from "@/lib/api/validate";
import { listUsers, upsertUsers } from "@/lib/store";

const MAX_USERS_PER_REQUEST = 5000;

export const POST = handler(async request => {
  requireApiKey(request);
  const body = await readJson(request);
  const items = asBatch(body, "users", MAX_USERS_PER_REQUEST);

  const { valid, rejected } = partition(items, normalizeUser);
  if (!valid.length) throw allRejected(rejected);

  const byId = new Map(valid.map(user => [user.id, user]));
  const result = await upsertUsers([...byId.values()]);
  return {
    body: { received: items.length, ...result, rejected },
  };
});

export const GET = handler(async request => {
  requireApiKey(request);
  const users = await listUsers();
  users.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  return { body: { count: users.length, users } };
});
