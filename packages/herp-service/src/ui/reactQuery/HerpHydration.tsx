import React, { createContext, useContext, useEffect, useMemo, useState } from "react";

const HydrationContext = createContext(false);

export function HerpHydrationProvider({ children }: { children: React.ReactNode }) {
    //@ts-ignore
  const isServer = !!import.meta.env.SSR;

  // Server ist "hydrated" im Sinne von: wir wollen dort nicht blocken,
  // aber Queries laufen eh nicht. Für Client setzen wir erst nach useEffect true.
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