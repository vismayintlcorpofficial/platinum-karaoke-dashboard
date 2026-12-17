"use client";

import { createContext, useContext } from "react";
import { can } from "@/lib/auth/roles";

// The signed-in user ({ name, email, role }), provided by the admin shell.
const UserContext = createContext(null);

export function UserProvider({ user, children }) {
  return <UserContext.Provider value={user}>{children}</UserContext.Provider>;
}

export function useCurrentUser() {
  return useContext(UserContext);
}

// e.g. const canExport = useCan("export");
export function useCan(permission) {
  const user = useContext(UserContext);
  return can(user?.role, permission);
}
