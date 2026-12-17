/* ------------------------------------------------------------------ */
/*  Admin accounts. Server only: never import this from a client       */
/*  component. Passwords are stored as scrypt hashes, never plain.     */
/*                                                                     */
/*  To add someone or change a password:                               */
/*    node scripts/hash-password.mjs "their-password"                  */
/*  then paste the printed hash into passwordHash below.               */
/*                                                                     */
/*  DEMO PASSWORDS (change these before going live):                   */
/*    superadmin@platinumkaraoke.com  SuperAdmin#2026                  */
/*    admin@platinumkaraoke.com       Admin#2026                       */
/* ------------------------------------------------------------------ */
import { scryptSync, timingSafeEqual } from "node:crypto";
import { ROLES } from "./roles";

const ACCOUNTS = [
  {
    email: "superadmin@platinumkaraoke.com",
    name: "Super Admin",
    role: ROLES.SUPER_ADMIN,
    passwordHash:
      "scrypt:ec6922b1e7a63b6fe623e72704842406:c51640bf1d1463084d547166141937ff775f11bcaf7f0d4d9a71e2a700017599733332ead89fb418f48bd655a0fa0502bb93ea7aba8fe56587a019acd9ee9d38",
  },
  {
    email: "admin@platinumkaraoke.com",
    name: "Admin",
    role: ROLES.ADMIN,
    passwordHash:
      "scrypt:6cf791713b9622cab8d75242e4a0d6c3:22216c4a4e85ded3efd1f60a79bb1f89d0f6e780c8753a90ed021073a90999d30e3285fd622e65f253d6eb8b498dac682a83a14d31d301ba39ccc355f640623e",
  },
];

// Used when the email doesn't exist, so a wrong email takes as long as a
// wrong password (doesn't reveal which emails are real).
const DUMMY_HASH =
  "scrypt:00000000000000000000000000000000:" + "0".repeat(128);

function verifyPassword(password, stored) {
  const [scheme, salt, hashHex] = stored.split(":");
  if (scheme !== "scrypt" || !salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, salt, expected.length);
  return timingSafeEqual(actual, expected);
}

// Returns { email, name, role } or null
export function authenticate(email, password) {
  const normalized = String(email || "").trim().toLowerCase();
  const account = ACCOUNTS.find(a => a.email === normalized);
  const ok = verifyPassword(String(password || ""), account?.passwordHash ?? DUMMY_HASH);
  if (!account || !ok) return null;
  return { email: account.email, name: account.name, role: account.role };
}
