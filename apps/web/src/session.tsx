import { createContext, useContext, useState, type ReactNode } from "react";

interface Session {
  token: string | null;
  setToken: (token: string | null) => void;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  return <SessionContext.Provider value={{ token, setToken }}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error("SessionProvider ausente.");
  return session;
}
