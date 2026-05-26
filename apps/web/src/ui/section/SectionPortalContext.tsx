import React, { useContext } from "react";

/**
 * Context that provides a panel-scoped portal container for section header actions.
 * Each TabPanel provides its own container so that SectionHeaderActions
 * from different split panels don't collide.
 */
const SectionPortalContext = React.createContext<HTMLElement | null>(null);

export function SectionPortalProvider({ children, container }: { children: React.ReactNode; container: HTMLElement | null }) {
    return (
        <SectionPortalContext.Provider value={container}>
            {children}
        </SectionPortalContext.Provider>
    );
}

export function useSectionPortal(): HTMLElement | null {
    return useContext(SectionPortalContext);
}
