import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth/session";
import { loadAdminPayload } from "@/lib/admin/load";
import AdminShell from "./_shell";

// Server layout: reads the signed-in user from the session cookie, loads
// the karaoke data (received through /api/v1, or demo data when
// DATA_SOURCE=mock) and hands both to the client shell. The proxy already
// blocks signed-out visitors; this check is a second safety net.
export default async function AdminLayout({ children }) {
  const cookieStore = await cookies();
  const session = await verifySessionToken(
    cookieStore.get(SESSION_COOKIE)?.value,
  );
  if (!session) redirect("/login");

  const user = { name: session.name, email: session.email, role: session.role };
  const data = await loadAdminPayload();
  return (
    <AdminShell user={user} data={data}>
      {children}
    </AdminShell>
  );
}
