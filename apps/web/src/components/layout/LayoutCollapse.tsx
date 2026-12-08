import type { ILayoutCollapseData } from 'herp-types';
import { LayoutFieldsetRaw } from '../layout/components/LayoutFieldset';
import { useAtomValue } from 'jotai';
import { FormLayoutFormInfoProvider, layoutElementMetaAtom, useForwardToParent } from './LayoutFormInfoContext';
import LayoutRegion from './LayoutRegion';
import { useLayoutSlotState } from './LayoutSlotState';
import { isRegionWithoutPlacements } from './LayoutUtils';

/**
 * @file The legacy collapse layout element: a collapsible titled container with its own container
 * scope (forwarding field paths and empty-field marks to its parent) and the source's header badge.
 * A collapse none of whose slots has a placement renders nothing, like a fieldset.
 */

type Props = {
    data: ILayoutCollapseData;
    slotMap: Map<string, React.ReactNode>;
};

export default function LayoutCollapse({ data, slotMap }: Props) {
    const forwardToParent = useForwardToParent();
    const { title, defaultOpen, region } = data.props;

    return (
        <FormLayoutFormInfoProvider onDispatch={forwardToParent}>
            <CollapseWithErrors title={title} defaultOpen={defaultOpen} region={region} slotMap={slotMap} />
        </FormLayoutFormInfoProvider>
    );
}

type CollapseWithErrorsProps = {
    title: string;
    defaultOpen?: boolean;
    region: import('herp-types').ILayoutRegion;
    slotMap: Map<string, React.ReactNode>;
};

function CollapseWithErrors({ title, defaultOpen, region, slotMap }: CollapseWithErrorsProps) {
    const meta = useAtomValue(layoutElementMetaAtom);
    const { placedSlots } = useLayoutSlotState();

    // No slot inside has a placement: the collapse has nothing to show.
    if (placedSlots && isRegionWithoutPlacements(region, placedSlots)) return null;

    return (
        <LayoutFieldsetRaw _hid="" label={title} collapsed={!defaultOpen} badge={meta.badge} labelComponent="subtitle1">
            <LayoutRegion region={region} slotMap={slotMap} />
        </LayoutFieldsetRaw>
    );
}
