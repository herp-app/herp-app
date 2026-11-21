import React, { useContext, useState } from "react";
import { SectionPortalProvider } from "./SectionPortalContext";

/**
 * @file A record page (display or form section) rendered inside another page — the detail pane of
 * a list + detail view. Its header leaves out the tab's breadcrumb, a form offers no "Save & Back"
 * (back would leave the host page), and the header actions it portals stay in its own header instead
 * of joining the host's.
 */

const EmbeddedSectionContext = React.createContext(false);

/** Whether the section renders embedded in another page. */
export function useEmbeddedSection(): boolean {
    return useContext(EmbeddedSectionContext);
}

export function EmbeddedSection({ children }: { children: React.ReactNode }) {
    // The portal target of this section's header — SectionHeader moves it into its action row.
    const [portal] = useState(() => document.createElement("div"));
    return <EmbeddedSectionContext.Provider value={true}>
        <SectionPortalProvider container={portal}>
            {children}
        </SectionPortalProvider>
    </EmbeddedSectionContext.Provider>;
}
