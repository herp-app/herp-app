import React, { createContext, useContext, useEffect, useMemo, useState } from "react";

/**
 * @file Tells an app page rendered with SSR whether it is hydrated on the client yet.
 * useAppQuery waits for this before it sends a request.
 */

const HydrationContext = createContext(false);

export function HerpHydrationProvider({ children }: { children: React.ReactNode }) {
    //@ts-ignore
  const isServer = !!import.meta.env.SSR;

  // On the server the value is true at once, so nothing waits there.
  // Queries do not run on the server anyway. On the client the value
  // turns true only after the first useEffect.
  const [hydrated, setHydrated] = useState(isServer);

  useEffect(() => {
    setHydrated(true);
  }, []);

  const value = useMemo(() => hydrated, [hydrated]);

  return <HydrationContext.Provider value={value}>{children}</HydrationContext.Provider>;
}

export function useHerpHydrated() {
  return useContext(HydrationContext);
}