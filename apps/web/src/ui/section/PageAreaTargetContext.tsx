import type { PageAreaKind } from 'herp-types';
import type { ReactElement, ReactNode } from 'react';
import { createContext, useContext, useMemo, useState } from 'react';
import styles from './PageAreaTargets.module.css';

/**
 * @file Targets of the page areas (layout element `pageArea`): the DOM elements a page host offers
 * for a layout's `rail`, `headerMedia` and `headerMeta` areas. Each tab panel provides its rail
 * element (`PanelRailTargetProvider`, only to its active tab); a page host (form or display section)
 * adds its header targets and provides the set to its layout (`PageAreaTargetProvider`). Without a
 * provider (phone, record modal, embedded display, kanban card) a layout renders its page areas
 * inline where they sit in the tree.
 */

/**
 * The page-area targets of a page host. Per area: key absent / `undefined` = the host has no such
 * target (the page area renders inline); `null` = the target exists but is not attached right now
 * (inactive tab, ref not set yet) — the page area stays mounted, detached from the DOM.
 * `disabled` switches off every control inside the portalled page areas (a record the user may
 * not update), like the host's own disabled fieldset does for the inline content.
 */
export type PageAreaTargets = Partial<Record<PageAreaKind, HTMLElement | null>> & {
    disabled?: boolean;
};

/** The rail element of the enclosing tab panel; `undefined` outside a tab panel. */
const PanelRailTargetContext = createContext<HTMLElement | null | undefined>(undefined);

/** Provides a tab panel's rail element to one tab's content (`null` for an inactive tab). */
export function PanelRailTargetProvider({ container, children }: { container: HTMLElement | null; children: ReactNode }): ReactElement {
    return <PanelRailTargetContext.Provider value={container}>{children}</PanelRailTargetContext.Provider>;
}

/** The rail element of the enclosing tab panel: `undefined` outside a tab panel, `null` while the
 *  tab is inactive or the element is not mounted yet. */
export function usePanelRailTarget(): HTMLElement | null | undefined {
    return useContext(PanelRailTargetContext);
}

/** The page-area targets the nearest page host offers; `null` = none (everything inline). */
const PageAreaTargetContext = createContext<PageAreaTargets | null>(null);

/** Provides page-area targets to the layout below; `value={null}` resets them, so a nested layout
 *  renders its page areas inline. */
export function PageAreaTargetProvider({ value, children }: { value: PageAreaTargets | null; children: ReactNode }): ReactElement {
    return <PageAreaTargetContext.Provider value={value}>{children}</PageAreaTargetContext.Provider>;
}

/** The page-area targets of the nearest page host; `null` = render page areas inline. */
export function usePageAreaTargets(): PageAreaTargets | null {
    return useContext(PageAreaTargetContext);
}

/** What a page host renders and provides for its page areas. */
export type PageHostTargets = {
    /** Provide to the host's layout through `PageAreaTargetProvider`. */
    targets: PageAreaTargets;
    /** The `headerMedia` target; render it in the page header's avatar slot. */
    headerMedia: ReactElement;
    /** The `headerMeta` target; render it in the page header's meta slot. */
    headerMeta: ReactElement;
};

/**
 * The page-area targets of a page host: its header targets (attached through callback refs, so
 * the targets update once they mount) plus the rail of the enclosing tab panel. `targets` and the
 * two target elements are stable until one of the elements or `disabled` changes.
 */
export function usePageHostTargets({ disabled }: { disabled?: boolean }): PageHostTargets {
    const [media, setMedia] = useState<HTMLDivElement | null>(null);
    const [meta, setMeta] = useState<HTMLDivElement | null>(null);
    const rail = usePanelRailTarget();
    const targets = useMemo<PageAreaTargets>(
        () => ({ rail, headerMedia: media, headerMeta: meta, disabled }),
        [rail, media, meta, disabled],
    );
    const headerMedia = useMemo(() => <div ref={setMedia} className={styles.headerMedia} />, []);
    const headerMeta = useMemo(() => <div ref={setMeta} className={styles.headerMeta} />, []);
    return useMemo(() => ({ targets, headerMedia, headerMeta }), [targets, headerMedia, headerMeta]);
}
