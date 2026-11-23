import type { PageAreaKind } from 'herp-types';
import type { ReactElement, ReactNode } from 'react';
import { createContext, useContext, useMemo, useState } from 'react';
import styles from './PageAreaTargets.module.css';

/**
 * @file Targets a page host (form, display or dashboard section) offers its layout: the DOM elements
 * for the layout's `headerMedia` and `headerMeta` page areas (layout element `pageArea`) and — inside
 * a tab panel (`TabPanelRailProvider`) — the place of the layout's sidebar rail, beside the whole
 * page. The host provides the set to its layout (`PageAreaTargetProvider`). Without a provider
 * (record modal, embedded display, kanban card) a layout renders its page areas inline where they
 * sit in the tree and no sidebar rail. A host that shows no page of its own but only the rail (the
 * form of a chosen kanban card) sets `railPage`: the layout's page is then the rail's first section.
 */

/**
 * The page-area targets of a page host. Per area: key absent / `undefined` = the host has no such
 * target (the page area renders inline); `null` = the target exists but is not attached right now
 * (inactive tab, ref not set yet) — the page area stays mounted, detached from the DOM.
 * `disabled` switches off every control inside the portalled page areas (a record the user may
 * not update), like the host's own disabled fieldset does for the inline content. `sidebarRail` is
 * the place of the layout's sidebar rail, with the same absent / `null` meaning. `railPage` (only
 * together with a `sidebarRail` place) moves the page itself into the rail.
 */
export type PageAreaTargets = Partial<Record<PageAreaKind, HTMLElement | null>> & {
    disabled?: boolean;
    sidebarRail?: HTMLElement | null;
    railPage?: RailPage;
};

/**
 * The page as the first section of the rail, for a host that has no room for a page beside the rail.
 * The rail then shows also for a layout without a rail of its own, and for a form without a layout.
 */
export type RailPage = {
    /** The key the rail's width, collapsed state and open section are remembered under while the
     *  host has no layout (with a layout it is the layout's hid, as on a page). */
    storageKey: string;
    /** Title of the page's section, already translated (e.g. "Edit"). */
    title: string;
    /** Icon of the page's section; default "edit". */
    icon?: string;
    /** Shown above the page inside its section (e.g. a save status). */
    header?: ReactNode;
    /** One small control in the header of the page's section, beside its title (e.g. a ⋮ menu with
     *  the record's actions). */
    action?: ReactNode;
};

/** Whether the page hosts below sit in a tab panel, where a page offers the place of a sidebar rail. */
const TabPanelRailContext = createContext<boolean>(false);

/** Marks the content of a tab panel's tab: its page hosts offer the place of a sidebar rail. */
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
    /** The place of the layout's sidebar rail, or `null` outside a tab panel (no rail then); hand
     *  it to the host's `Section` as `rail`, which puts it right of the whole page. */
    sidebarRail: ReactElement | null;
};

/**
 * The targets of a page host: its header targets and, inside a tab panel, the place of the sidebar
 * rail (all attached through callback refs, so the targets update once they mount). `targets` and
 * the target elements are stable until one of the elements or `disabled` changes.
 */
export function usePageHostTargets({ disabled }: { disabled?: boolean }): PageHostTargets {
    const [media, setMedia] = useState<HTMLDivElement | null>(null);
    const [meta, setMeta] = useState<HTMLDivElement | null>(null);
    const [railElement, setRailElement] = useState<HTMLDivElement | null>(null);
    const inTabPanel = useTabPanelRail();
    const targets = useMemo<PageAreaTargets>(
        // Outside a tab panel the rail key stays absent, so the layout renders no sidebar rail.
        () => ({ ...(inTabPanel ? { sidebarRail: railElement } : {}), headerMedia: media, headerMeta: meta, disabled }),
        [inTabPanel, railElement, media, meta, disabled],
    );
    const headerMedia = useMemo(() => <div ref={setMedia} className={styles.headerMedia} />, []);
    const headerMeta = useMemo(() => <div ref={setMeta} className={styles.headerMeta} />, []);
    const sidebarRail = useMemo(() => (inTabPanel ? <div ref={setRailElement} className={styles.sidebarRail} /> : null), [inTabPanel]);
    return useMemo(
        () => ({ targets, headerMedia, headerMeta, sidebarRail }),
        [targets, headerMedia, headerMeta, sidebarRail],
    );
}
