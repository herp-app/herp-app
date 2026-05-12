import type { IValues } from 'herp-types';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

/**
 * Shared preview state for the DisplayDesigner:
 *
 *  - `mode = 'structure'` — canvas renders compact field-info chips (label ·
 *    name · type). The default; safe without any content picked.
 *  - `mode = 'preview'`   — canvas renders the real display widget with the
 *    picked content's values flowing into each placement. Without a picked
 *    `contentId` the canvas falls back to structure.
 *
 *  Lives at the DisplayDesigner root so the header controls (mode toggle +
 *  content picker) and the canvas (FieldChip rendering) share one source of
 *  truth without prop-drilling through ElementPlacer.
 */

export type DisplayPreviewMode = 'structure' | 'preview';

export interface DisplayPreviewState {
    mode: DisplayPreviewMode;
    contentId?: string;
    values?: IValues;
}

export interface DisplayPreviewActions {
    setMode(mode: DisplayPreviewMode): void;
    setContent(contentId: string | undefined, values: IValues | undefined): void;
}

const StateContext = createContext<DisplayPreviewState>({ mode: 'structure' });
const ActionsContext = createContext<DisplayPreviewActions>({
    setMode: () => {},
    setContent: () => {},
});

export function DisplayPreviewProvider({ children }: { children: ReactNode }) {
    const [state, setState] = useState<DisplayPreviewState>({ mode: 'structure' });
    const actions = useMemo<DisplayPreviewActions>(() => ({
        setMode: (mode) => setState((prev) => ({ ...prev, mode })),
        setContent: (contentId, values) => setState((prev) => ({ ...prev, contentId, values })),
    }), []);
    return (
        <StateContext.Provider value={state}>
            <ActionsContext.Provider value={actions}>
                {children}
            </ActionsContext.Provider>
        </StateContext.Provider>
    );
}

export function useDisplayPreview(): DisplayPreviewState {
    return useContext(StateContext);
}

export function useDisplayPreviewActions(): DisplayPreviewActions {
    return useContext(ActionsContext);
}
