import React, { useContext, useMemo, useRef } from "react";

type VersionGetter = () => number;

const SharedDocumentVersionContext = React.createContext<React.MutableRefObject<VersionGetter | null> | null>(null);

export function SharedDocumentVersionProvider({ children }: { children: React.ReactNode }) {
    const ref = useRef<VersionGetter | null>(null);
    return <SharedDocumentVersionContext.Provider value={ref}>{children}</SharedDocumentVersionContext.Provider>;
}

/**
 * Used by hooks built on useSharedDocument (e.g. useFormCollaboration) to publish
 * a stable version getter. The getter returns the latest optimistic version after
 * each updateDocument call.
 */
export function useSharedDocumentVersionPublisher(getVersion: VersionGetter | null) {
    const ref = useContext(SharedDocumentVersionContext);
    if (ref) {
        ref.current = getVersion;
    }
}

/**
 * Returns a stable getter for the current SharedDocument version, or null when no
 * SharedDocument is active in this subtree.
 */
export function useSharedDocumentVersion(): () => number | null {
    const ref = useContext(SharedDocumentVersionContext);
    return useMemo(() => () => ref?.current ? ref.current() : null, [ref]);
}
