import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

/**
 * Shared preview state for the DashboardDesigner.
 *
 *  - `mode = 'structure'` — canvas renders the compact `StandaloneVariantChip`
 *    info card for every placement.
 *  - `mode = 'preview'`   — canvas renders the real `<LayoutText>` /
 *    `<LayoutDisplay>` / `<LayoutView>` components, each of which fetches its
 *    own data via the placement's hardcoded `displayReference` /
 *    `viewReference` + `contentId`.
 *
 * Dashboards aren't bound to an entity or content record (dashboards link
 * via menu Link items, which don't carry a `contentId`), so the preview is
 * just a structure ↔ rendered toggle. There's no entity / sample picker
 * because each Display element resolves itself.
 */

export type DashboardPreviewMode = 'structure' | 'preview';

export interface DashboardPreviewState {
    mode: DashboardPreviewMode;
}

export interface DashboardPreviewActions {
    setMode(mode: DashboardPreviewMode): void;
}

const StateContext = createContext<DashboardPreviewState>({ mode: 'structure' });
const ActionsContext = createContext<DashboardPreviewActions>({ setMode: () => {} });

export function DashboardPreviewProvider({ children }: { children: ReactNode }) {
    const [state, setState] = useState<DashboardPreviewState>({ mode: 'structure' });
    const actions = useMemo<DashboardPreviewActions>(() => ({
        setMode: (mode) => setState({ mode }),
    }), []);
    return (
        <StateContext.Provider value={state}>
            <ActionsContext.Provider value={actions}>
                {children}
            </ActionsContext.Provider>
        </StateContext.Provider>
    );
}

export function useDashboardPreview(): DashboardPreviewState {
    return useContext(StateContext);
}

export function useDashboardPreviewActions(): DashboardPreviewActions {
    return useContext(ActionsContext);
}
