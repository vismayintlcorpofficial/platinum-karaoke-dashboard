/* ------------------------------------------------------------------ */
/*  Roles, page access and permissions.                                */
/*  Safe to import anywhere (proxy, server and browser): no secrets.   */
/* ------------------------------------------------------------------ */

export const ROLES = {
  SUPER_ADMIN: "super_admin",
  ADMIN: "admin",
};

export const ROLE_LABELS = {
  super_admin: "Super Admin",
  admin: "Admin",
};

const ALL = Object.values(ROLES);

// Which roles can open each admin page. Both roles see everything for now;
// to lock a page to Super Admins only, change ALL to [ROLES.SUPER_ADMIN].
// Sub-paths inherit from their parent ("/admin/users" covers "/admin/users/x").
export const PAGE_ACCESS = {
  "/admin": ALL, // Dashboard
  "/admin/dashboard": ALL,
  "/admin/songs": ALL,
  "/admin/artists": ALL,
  "/admin/users": ALL,
};

// Actions that only some roles may do.
export const PERMISSIONS = {
  export: [ROLES.SUPER_ADMIN], // Export CSV buttons on tables
};

export function canAccess(role, pathname) {
  if (!ALL.includes(role)) return false;
  // Longest matching prefix wins, so "/admin/users" beats "/admin"
  const match = Object.keys(PAGE_ACCESS)
    .filter(p => pathname === p || pathname.startsWith(`${p}/`))
    .sort((a, b) => b.length - a.length)[0];
  return match ? PAGE_ACCESS[match].includes(role) : true;
}

export function can(role, permission) {
  return PERMISSIONS[permission]?.includes(role) ?? false;
}
