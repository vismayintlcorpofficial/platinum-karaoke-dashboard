// Usage: node scripts/generate-api-key.mjs [name]
// Prints a new random API key and the line to add to INGEST_API_KEYS.
import { randomBytes } from "node:crypto";

const name = (process.argv[2] || "").trim();
if (name && !/^[A-Za-z0-9._-]+$/.test(name)) {
  console.error("Name may only contain letters, digits, '.', '_' and '-'.");
  process.exit(1);
}
const key = "pk_" + randomBytes(32).toString("base64url");
console.log(`API key:  ${key}`);
console.log("");
console.log("Add it to INGEST_API_KEYS on the server (comma separated if you have several):");
console.log(`  INGEST_API_KEYS="${name ? `${name}:` : ""}${key}"`);
console.log("");
console.log("Give the key to whoever sends the data. It is shown only here; keep it secret.");
