import type { ILayoutFieldsetData } from 'herp-types';
import { layoutTreeSlotIds } from 'herp-types/utils';
import { LayoutFieldsetRaw } from '../layout/components/LayoutFieldset';
import { useAtomValue } from 'jotai';
import { FormLayoutFormInfoProvider, layoutElementMetaAtom, useForwardToParent } from './LayoutFormInfoContext';
import { useLayoutSlotState } from './LayoutSlotState';
import LayoutRegion from './LayoutRegion';
import EmptyFieldsCount from './EmptyFieldsCount';
import { useState } from 'react';
import { CardActionsProvider } from '../../ui/section/CardActions';
import styles from './LayoutFieldset.module.css';
import { isRegionWithoutPlacements } from './LayoutUtils';

/**
 * @file The fieldset layout element: a titled (optionally collapsible) container with its own
 * container scope, an optional icon and description, and a header badge made of the source's badge
 * (e.g. a form's error counter) and the platform's "+N empty" count of the fields hidden inside it.
 * When every field inside is hidden as empty there is nothing to unfold: the card drops its toggle
 * and shows only its header with the count. It stays the same collapsible
 * card while it does (`collapseDisabled`), so a view inside is not mounted again. A card's header holds the action
 * buttons of the views embedded in it. A card none of whose slots has a placement (a feature that
 * is switched off left it empty) renders nothing.
 */

type Props = {
    data: ILayoutFieldsetData;
    slotMap: Map<string, React.ReactNode>;
};

export default function LayoutFieldset({ data, slotMap }: Props) {
    const forwardToParent = useForwardToParent();

    return (
        <FormLayoutFormInfoProvider onDispatch={forwardToParent}>
            <FieldsetWithErrors props={data.props} slotMap={slotMap} />
        </FormLayoutFormInfoProvider>
    );
}

type FieldsetWithErrorsProps = {
    props: ILayoutFieldsetData['props'];
    slotMap: Map<string, React.ReactNode>;
};

function FieldsetWithErrors({ props, slotMap }: FieldsetWithErrorsProps) {
    const meta = useAtomValue(layoutElementMetaAtom);
    const { hidingEmpty, emptiedSlots, placedSlots } = useLayoutSlotState();
    // Nothing to unfold: every slot inside was emptied by hiding its empty fields, or holds nothing.
    const slotIds = layoutTreeSlotIds(props.region);
    const allEmpty = hidingEmpty && slotIds.some((id) => emptiedSlots.has(id))
        && slotIds.every((id) => emptiedSlots.has(id) || !slotMap.has(id));
    // A card offers its header to the action buttons of the views inside it.
    const card = props.variant === 'card';
    const [actionsHost, setActionsHost] = useState<HTMLElement | null>(null);

    // No slot inside has a placement: the card has nothing to show.
    if (placedSlots && isRegionWithoutPlacements(props.region, placedSlots)) return null;

    return (
        <LayoutFieldsetRaw
            _hid=""
            label={props.label}
            icon={props.icon}
            description={props.description}
            variant={props.variant}
            labelVariant={props.labelVariant}
            collapsible={props.collapsible}
            collapseDisabled={allEmpty}
            defaultOpen={props.defaultOpen}
            iconExpanded={props.iconExpanded}
            iconCollapsed={props.iconCollapsed}
            hideToggleIcon={props.hideToggleIcon}
            badge={<>
                {meta.badge}
                <EmptyFieldsCount />
                {card && <span ref={setActionsHost} className={styles.headerActions} />}
            </>}
        >
            <CardActionsProvider container={card ? actionsHost : undefined}>
                <LayoutRegion region={props.region} slotMap={slotMap} />
            </CardActionsProvider>
        </LayoutFieldsetRaw>
    );
}
