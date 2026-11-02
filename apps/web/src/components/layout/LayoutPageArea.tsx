import type { ILayoutPageAreaData, PageAreaKind } from 'herp-types';
import type { ReactElement, ReactNode } from 'react';
import { createContext, useContext, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import LayoutRegion from './LayoutRegion';
import type { PageAreaTargets } from '../../ui/section/PageAreaTargetContext';
import styles from './LayoutPageArea.module.css';

/**
 * @file Layout element `pageArea`: a region the page host shows at a fixed page position (`rail`
 * on the right of the tab panel, `headerMedia` / `headerMeta` in the page header). At the layout's
 * root level, with a target offered by the page host, the region is portalled into that target —
 * still a child of the layout in the React tree, so form atoms, display state and data context
 * reach it. Without a target (phone, record modal, embedded display, kanban card, nested layout,
 * or not at the root level) it renders inline where it sits. `label` and `icon` wait for the kit.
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

type PortalProps = {
    /** `null` while the target is not attached: the content stays mounted, detached. */
    target: HTMLElement | null;
    area: PageAreaKind;
    disabled?: boolean;
    children: ReactNode;
};

/**
 * Portals the page area into its target through an own node, which is attached while the target
 * exists and detached otherwise. The portal always renders into that node, so switching tabs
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

type Props = {
    data: ILayoutPageAreaData;
    slotMap: Map<string, ReactNode>;
    /** The page area sits at the layout's root level (the only place it may be portalled). */
    atRoot?: boolean;
};

export default function LayoutPageArea({ data, slotMap, atRoot }: Props): ReactElement {
    const scope = useLayoutPageAreaScope();
    const { area, region } = data.props;
    const content = <LayoutRegion region={region} slotMap={slotMap} />;
    const target = atRoot && scope ? scope[area] : undefined;
    if (target === undefined) return content;
    return <PageAreaPortal target={target} area={area} disabled={scope?.disabled}>{content}</PageAreaPortal>;
}
