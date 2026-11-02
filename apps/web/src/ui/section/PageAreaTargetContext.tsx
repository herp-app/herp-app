import type { PageAreaKind } from 'herp-types';
import type { ReactElement, ReactNode } from 'react';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import styles from './PageAreaTargets.module.css';

/**
 * @file Targets of the page areas (layout element `pageArea`): the DOM elements a page host offers
 * for a layout's `rail`, `headerMedia` and `headerMeta` areas. A page host (form, display or
 * dashboard section) offers its header targets and — inside a tab panel (`TabPanelRailProvider`) —
 * a rail target in its own right sidebar (`PageHostRail`, the resizable `SidebarRight`), and
 * provides the set to its layout (`PageAreaTargetProvider`). Without a provider (phone, record
 * modal, embedded display, kanban card) a layout renders its page areas inline where they sit in
 * the tree.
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

/** Whether the page hosts below sit in a tab panel, where a page gets a right sidebar for its rail. */
const TabPanelRailContext = createContext<boolean>(false);

/** Marks the content of a tab panel's tab: its page hosts offer a rail target in a right sidebar. */
export function TabPanelRailProvider({ children }: { children: ReactNode }): ReactElement {
    return <TabPanelRailContext.Provider value>{children}</TabPanelRailContext.Provider>;
}

/** Whether the enclosing page host sits in a tab panel (and so offers a rail target). */
export function useTabPanelRail(): boolean {
    return useContext(TabPanelRailContext);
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
    /** The `rail` target, or `null` outside a tab panel (the rail then renders inline); render it
     *  as the content of the host's right sidebar (`PageHostRail`). */
    rail: ReactElement | null;
    /** Whether a rail page area currently shows anything in the rail target — the sidebar opens
     *  only then. */
    railOpen: boolean;
};

/** Tracks whether `element` has child nodes (portalled page areas come and go). */
function useHasChildren(element: HTMLElement | null): boolean {
    const [hasChildren, setHasChildren] = useState(false);
    useEffect(() => {
        if (!element) {
            setHasChildren(false);
            return;
        }
        const update = () => setHasChildren(element.childNodes.length > 0);
        update();
        const observer = new MutationObserver(update);
        observer.observe(element, { childList: true });
        return () => observer.disconnect();
    }, [element]);
    return hasChildren;
}

/**
 * The page-area targets of a page host: its header targets and, inside a tab panel, its rail target
 * (all attached through callback refs, so the targets update once they mount). `targets` and the
 * target elements are stable until one of the elements or `disabled` changes.
 */
export function usePageHostTargets({ disabled }: { disabled?: boolean }): PageHostTargets {
    const [media, setMedia] = useState<HTMLDivElement | null>(null);
    const [meta, setMeta] = useState<HTMLDivElement | null>(null);
    const [railElement, setRailElement] = useState<HTMLDivElement | null>(null);
    const inTabPanel = useTabPanelRail();
    const railOpen = useHasChildren(inTabPanel ? railElement : null);
    const targets = useMemo<PageAreaTargets>(
        // Outside a tab panel the rail key stays absent, so the rail page area renders inline.
        () => ({ ...(inTabPanel ? { rail: railElement } : {}), headerMedia: media, headerMeta: meta, disabled }),
        [inTabPanel, railElement, media, meta, disabled],
    );
    const headerMedia = useMemo(() => <div ref={setMedia} className={styles.headerMedia} />, []);
    const headerMeta = useMemo(() => <div ref={setMeta} className={styles.headerMeta} />, []);
    const rail = useMemo(() => (inTabPanel ? <div ref={setRailElement} className={styles.rail} /> : null), [inTabPanel]);
    return useMemo(
        () => ({ targets, headerMedia, headerMeta, rail, railOpen }),
        [targets, headerMedia, headerMeta, rail, railOpen],
    );
}
