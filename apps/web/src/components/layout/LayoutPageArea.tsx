import type { ILayoutElement, ILayoutPageAreaData, ILayoutRegion, PageAreaKind } from 'herp-types';
import type { ReactElement, ReactNode } from 'react';
import { createContext, useContext, useLayoutEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { layoutChildRegions } from 'herp-types/utils';
import LayoutRegion from './LayoutRegion';
import { LayoutVisibilityProvider, useLayoutVisibilityContext, type LayoutVisibilityApi } from './LayoutVisibility';
import { useLayoutSlotState } from './LayoutSlotState';
import type { PageAreaTargets } from '../../ui/section/PageAreaTargetContext';
import type { PageAreaPlacement } from '../filter/contextFilterFields';
import styles from './LayoutPageArea.module.css';

/**
 * @file Layout element `pageArea`: a region the page host shows at a fixed page position (`rail`
 * on the right of the tab panel, `headerMedia` / `headerMeta` in the page header). At the layout's
 * root level, with a target offered by the page host, the region is portalled into that target —
 * still a child of the layout in the React tree, so form atoms, display state and data context
 * reach it. Without a target (phone, record modal, embedded display, kanban card, nested layout,
 * or not at the root level) it renders inline where it sits. The visibility rules of the nodes in
 * its region see that placement as the `ctx_pageArea` pseudo field (`placed` / `inline`); `Layout`
 * applies the same placement to the placement conditions of the slots inside it. The page area's
 * own visibility-group membership is evaluated outside that scope, without `ctx_pageArea`. A placed
 * page area whose region shows nothing under those rules stays mounted but out of its target, so an
 * "inline only" rail leaves the page's sidebar closed and an empty `headerMeta` still counts as
 * `:empty`. That check knows the layout's rules, not the widgets: a slot with content counts as
 * showing even if its widget draws nothing. `label` and `icon` wait for the kit.
 */

/** The page-area targets of the layout being rendered (set by `Layout` from its page host). */
const LayoutPageAreaScopeContext = createContext<PageAreaTargets | null>(null);

/** Provides the page-area targets of the page host to the page areas of one layout. */
export function LayoutPageAreaScope({ value, children }: { value: PageAreaTargets | null; children: ReactNode }): ReactElement {
    return <LayoutPageAreaScopeContext.Provider value={value}>{children}</LayoutPageAreaScopeContext.Provider>;
}

/** The page-area targets of the layout being rendered; `null` = render page areas inline. */
export function useLayoutPageAreaScope(): PageAreaTargets | null {
    return useContext(LayoutPageAreaScopeContext);
}

/** Where a page area of `area` renders: `placed` when it sits at the layout's root level and the
 *  page host offers a target for its area (attached or not yet: `null` still portals), `inline`
 *  otherwise. */
export function pageAreaPlacement(area: PageAreaKind, atRoot: boolean, scope: PageAreaTargets | null): PageAreaPlacement {
    return atRoot && scope && scope[area] !== undefined ? 'placed' : 'inline';
}

type PortalProps = {
    /** `null` while the target is not attached or the region shows nothing: the content stays
     *  mounted, detached. */
    target: HTMLElement | null;
    area: PageAreaKind;
    disabled?: boolean;
    children: ReactNode;
};

/**
 * Portals the page area into its target through an own node, which is attached while the target
 * is given and detached otherwise. The portal always renders into that node, so switching tabs
 * (target → null → target) never remounts the content. The disabled fieldset restores the host's
 * native disable, which the portal leaves behind in the DOM.
 */
function PageAreaPortal({ target, area, disabled, children }: PortalProps): ReactElement {
    const [node] = useState(() => document.createElement('div'));
    useLayoutEffect(() => {
        node.dataset.pageArea = area;
    }, [node, area]);
    useLayoutEffect(() => {
        if (!target) return undefined;
        target.appendChild(node);
        return () => {
            if (node.parentNode === target) target.removeChild(node);
        };
    }, [node, target]);
    return createPortal(
        <fieldset disabled={!!disabled} className={styles.reset}>{children}</fieldset>,
        node,
    );
}

/** The stable id of a layout element's node (every variant carries one). */
function elementNodeId(element: ILayoutElement): string | undefined {
    const key = Object.keys(element).find((k) => k !== '_hid');
    return key ? (element as unknown as Record<string, { id?: string } | undefined>)[key]?.id : undefined;
}

const NO_SLOTS: ReadonlySet<string> = new Set<string>();

/**
 * Whether `region` puts anything on the page, by the rules `LayoutElement` and `Layout` render it
 * with: a node hidden by its group counts as nothing, a slot needs a placement that survived its
 * condition (`slotMap`) and more than empty-field reporters (`emptiedSlots`), a container needs
 * something inside it. A fieldset is the exception for emptied slots: its header shows their
 * "+N empty" count. A page area below the root renders inline, whatever its parent's placement.
 */
function regionShowsAnything(
    region: ILayoutRegion | undefined,
    slotMap: Map<string, ReactNode>,
    visibility: LayoutVisibilityApi,
    emptiedSlots: ReadonlySet<string>,
): boolean {
    return (region?.elements ?? []).some((element) => {
        if (!element || typeof element !== 'object') return false;
        if (!visibility.isNodeVisible(elementNodeId(element))) return false;
        if ('slot' in element) return slotMap.has(element.slot.id) && !emptiedSlots.has(element.slot.id);
        if ('heading' in element) return true;
        const innerVisibility = 'pageArea' in element ? visibility.withContext({ pageArea: 'inline' }) : visibility;
        const innerEmptied = 'fieldset' in element ? NO_SLOTS : emptiedSlots;
        return layoutChildRegions(element).some((child) => regionShowsAnything(child, slotMap, innerVisibility, innerEmptied));
    });
}

type Props = {
    data: ILayoutPageAreaData;
    slotMap: Map<string, ReactNode>;
    /** The page area sits at the layout's root level (the only place it may be portalled). */
    atRoot?: boolean;
};

export default function LayoutPageArea({ data, slotMap, atRoot }: Props): ReactElement {
    const scope = useLayoutPageAreaScope();
    const { area, region } = data.props;
    const placement = pageAreaPlacement(area, !!atRoot, scope);
    // The nodes of the region see where it renders (`ctx_pageArea`).
    const visibility = useLayoutVisibilityContext();
    const regionVisibility = useMemo(() => visibility.withContext({ pageArea: placement }), [visibility, placement]);
    const { emptiedSlots } = useLayoutSlotState();
    const content = (
        <LayoutVisibilityProvider value={regionVisibility}>
            <LayoutRegion region={region} slotMap={slotMap} />
        </LayoutVisibilityProvider>
    );
    if (placement === 'inline' || !scope) return content;
    // Nothing to show: no node in the target, or the rail would open empty.
    const target = regionShowsAnything(region, slotMap, regionVisibility, emptiedSlots) ? scope[area] ?? null : null;
    return <PageAreaPortal target={target} area={area} disabled={scope?.disabled}>{content}</PageAreaPortal>;
}
