import type { ContextContract } from 'herp-context';
import React, { createContext, useContext, useMemo } from 'react';

export interface AvailableContracts {
    /** The set of context keys the picker may offer. */
    keys: Set<string>;
    /** Regex disallow-list applied on top of `keys` (rare sandbox cases). */
    exclude: RegExp[];
    /** The contracts themselves, for tooling / future schema-only injection. */
    contracts: ContextContract[];
}

const ConfigContextReact = createContext<AvailableContracts | null>(null);

interface ConfigContextProps {
    /** The contracts the *designed runtime* will have at this authoring surface. */
    provides: ContextContract[];
    /** Optional keys to hide even if inherited from a parent ConfigContext. */
    exclude?: RegExp[];
    children: React.ReactNode;
}

/**
 * Declares — schema-only — exactly the context contracts the runtime being
 * designed will have. The pill picker reads this (via `useAvailableContracts`)
 * instead of the designer's own live `<Form>` contexts, so designer scaffolding
 * (the config form's `formValues`, preview contexts) cannot leak into the
 * offered keys. Nests: a child ConfigContext unions its provides with the
 * parent's. This replaces the hand-written regex `dataInputScope` for surfaces
 * that adopt it; surfaces without a ConfigContext keep the regex path.
 */
export function ConfigContext({ provides, exclude, children }: ConfigContextProps) {
    const parent = useContext(ConfigContextReact);
    const value = useMemo<AvailableContracts>(() => {
        const contracts = parent ? [...parent.contracts, ...provides] : provides;
        return {
            keys: new Set(contracts.map((c) => c.key)),
            exclude: [...(parent?.exclude ?? []), ...(exclude ?? [])],
            contracts,
        };
    }, [parent, provides, exclude]);
    return <ConfigContextReact.Provider value={value}>{children}</ConfigContextReact.Provider>;
}

/**
 * The contracts of the enclosing ConfigContext, or `null` when none is mounted
 * (callers then fall back to the legacy `dataInputScope` regex gate).
 */
export function useAvailableContracts(): AvailableContracts | null {
    return useContext(ConfigContextReact);
}
