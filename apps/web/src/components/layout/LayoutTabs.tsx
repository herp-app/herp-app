import type { ILayoutTabsData } from 'herp-types';
import React from 'react';
import { LayoutTabsRaw } from '../layout/components/LayoutTabs';
import { useAtomValue } from 'jotai';
import { FormLayoutFormInfoProvider, layoutElementMetaAtom, useForwardToParent } from './LayoutFormInfoContext';
import LayoutRegion from './LayoutRegion';

/**
 * @file The tabs layout element: one container scope per tab panel (forwarding its field paths and
 * empty-field marks to the enclosing container) with the source's per-tab badge on top of the
 * panel. Each tab passes its id, label and icon and the tabs' `defaultTab` on to the plain tabs.
 * All tabs stay mounted, so a field in a closed tab still tells the container around the tabs its
 * path, and an outer error badge counts it. A layout made in code can set `onlyActivePanel`, then
 * only the open tab is mounted.
 */

type Props = {
    data: ILayoutTabsData;
    slotMap: Map<string, React.ReactNode>;
};

export default function LayoutTabs({ data, slotMap }: Props) {
    const forwardToParent = useForwardToParent();
    const tabs = data.props.tabs;

    return (
        <LayoutTabsRaw
            label={data.id}
            defaultTab={data.props.defaultTab}
            onlyActivePanel={data.props.onlyActivePanel}
            tabs={tabs.map(tab => ({
                id: tab.id,
                label: tab.label,
                icon: tab.icon,
                children: (
                    <FormLayoutFormInfoProvider onDispatch={forwardToParent}>
                        <TabBadgeSlot />
                        <LayoutRegion region={tab.region} slotMap={slotMap} />
                    </FormLayoutFormInfoProvider>
                ),
            }))}
        />
    );
}

/** Renders the source-supplied per-container badge (e.g. Form's error chip) at the top of each tab
 *  panel. Each tab has its own scope, so a per-tab badge component (e.g. FormErrorCounter) reading
 *  the local `layoutFormInfoAtom` resolves to that tab's own field paths. */
function TabBadgeSlot() {
    const meta = useAtomValue(layoutElementMetaAtom);
    if (!meta.badge) return null;
    return <>{meta.badge}</>;
}
