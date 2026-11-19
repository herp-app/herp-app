import type { ReactElement, ReactNode } from 'react';
import { createContext, useCallback, useContext, useEffect, useMemo } from 'react';
import LayoutEmptyFieldReporter from './LayoutEmptyFieldReporter';
import styles from './LayoutEmptyContent.module.css';

/**
 * @file Lets a non-field placement of a layout (an embedded view) count as empty where the layout
 * hides its empty fields (designer, 2026-11-19): content that only knows after loading whether it
 * has anything to show reports it through `useLayoutEmptyContent().setEmpty`. While it reports
 * empty and the layout hides empty fields, the dispatcher treats the placement like a hidden empty
 * field — its slot loses its box, a fieldset holding nothing else shows only its header — and this
 * wrapper keeps the content mounted but hidden (so it keeps watching its data) and adds it to the
 * container's "+N empty" count. Outside such a layout the hook returns `null`: nothing is hidden.
 */

export interface ILayoutEmptyContent {
    /** The layout hides empty fields right now. */
    hiding: boolean;
    /** This placement currently reports itself empty. */
    empty: boolean;
    /** Report whether this placement has nothing to show (call from an effect). */
    setEmpty: (empty: boolean) => void;
}

const LayoutEmptyContentContext = createContext<ILayoutEmptyContent | null>(null);

/** The empty-content channel of the placement this content renders in; `null` outside a layout. */
export function useLayoutEmptyContent(): ILayoutEmptyContent | null {
    return useContext(LayoutEmptyContentContext);
}

type Props = {
    /** Stable key of the placement within its layout. */
    placementKey: string;
    hiding: boolean;
    empty: boolean;
    /** The dispatcher's report sink (stable). */
    onReport: (placementKey: string, empty: boolean) => void;
    children: ReactNode;
};

export function LayoutEmptyContent({ placementKey, hiding, empty, onReport, children }: Props): ReactElement {
    // Stable, so a content's reporting effect does not re-run with every change of state.
    const setEmpty = useCallback((next: boolean) => onReport(placementKey, next), [onReport, placementKey]);
    const value = useMemo<ILayoutEmptyContent>(() => ({ hiding, empty, setEmpty }), [hiding, empty, setEmpty]);
    // A placement that leaves takes its report with it.
    useEffect(() => () => onReport(placementKey, false), [onReport, placementKey]);
    const hidden = hiding && empty;
    return (
        <LayoutEmptyContentContext.Provider value={value}>
            {hidden && <LayoutEmptyFieldReporter pathId={`content:${placementKey}`} />}
            <div className={styles.root} hidden={hidden}>{children}</div>
        </LayoutEmptyContentContext.Provider>
    );
}
