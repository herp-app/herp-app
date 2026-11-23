import type { ILayoutFieldsetData } from 'herp-types';
import { LayoutFieldsetRaw } from '../layout/components/LayoutFieldset';
import { useAtomValue } from 'jotai';
import { FormLayoutFormInfoProvider, layoutElementMetaAtom, useForwardToParent } from './LayoutFormInfoContext';
import { useLayoutSlotState } from './LayoutSlotState';
import LayoutRegion from './LayoutRegion';
import EmptyFieldsCount from './EmptyFieldsCount';
import { useState } from 'react';
import { CardActionsProvider } from '../../ui/section/CardActions';
import styles from './LayoutFieldset.module.css';

/**
 * @file The fieldset layout element: a titled (optionally collapsible) container with its own
 * container scope, an optional icon and description, and a header badge made of the source's badge
 * (e.g. a form's error counter) and the platform's "+N empty" count of the fields hidden inside it.
 * When every field inside is hidden as empty there is nothing to unfold: the card drops its toggle
 * and shows only its header with the count (designer, 2026-11-17). It stays the same collapsible
 * card while it does (`collapseDisabled`), so a view inside is not mounted again. A card's header holds the action
 * buttons of the views embedded in it (designer, 2026-11-20).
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

/** The ids of every slot inside a region, nested containers included. */
function collectSlotIds(node: unknown, ids: Array<string> = []): Array<string> {
    if (Array.isArray(node)) {
        node.forEach((entry) => collectSlotIds(entry, ids));
    } else if (node && typeof node === 'object') {
        const slot = (node as { slot?: { id?: unknown } }).slot;
        if (slot && typeof slot.id === 'string') ids.push(slot.id);
        Object.values(node).forEach((value) => {
            if (value && typeof value === 'object') collectSlotIds(value, ids);
        });
    }
    return ids;
}

type FieldsetWithErrorsProps = {
    props: ILayoutFieldsetData['props'];
    slotMap: Map<string, React.ReactNode>;
};

function FieldsetWithErrors({ props, slotMap }: FieldsetWithErrorsProps) {
    const meta = useAtomValue(layoutElementMetaAtom);
    const { hidingEmpty, emptiedSlots } = useLayoutSlotState();
    // Nothing to unfold: every slot inside was emptied by hiding its empty fields, or holds nothing.
    const slotIds = collectSlotIds(props.region);
    const allEmpty = hidingEmpty && slotIds.some((id) => emptiedSlots.has(id))
        && slotIds.every((id) => emptiedSlots.has(id) || !slotMap.has(id));
    // A card offers its header to the action buttons of the views inside it.
    const card = props.variant === 'card';
    const [actionsHost, setActionsHost] = useState<HTMLElement | null>(null);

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
