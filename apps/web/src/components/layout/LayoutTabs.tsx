import type { ILayoutTabsData } from 'herp-types';
import React from 'react';
import { LayoutTabsRaw } from '../layout/components/LayoutTabs';
import { useAtomValue, useSetAtom } from 'jotai';
import { FormLayoutFormInfoProvider, layoutElementMetaAtom, addPathAtom } from './LayoutFormInfoContext';
import LayoutRegion from './LayoutRegion';

/**
 * @file The tabs element of a layout. Each tab renders its region in its own form-info scope, and
 * passes its id, label and icon and the tabs' `defaultTab` on to the plain tabs. All tabs stay
 * mounted, so a field in a closed tab still tells the container around the tabs its path, and an
 * outer error badge counts it. A layout made in code can set `onlyActivePanel`, then only the open
 * tab is mounted.
 */

type Props = {
    data: ILayoutTabsData;
    slotMap: Map<string, React.ReactNode>;
};

export default function LayoutTabs({ data, slotMap }: Props) {
    const parentAddPath = useSetAtom(addPathAtom);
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
                    <FormLayoutFormInfoProvider onDispatch={(action) => {
                        if (action.type === "ADD_PATH") setTimeout(() => parentAddPath(action.pathId), 10);
                    }}>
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
