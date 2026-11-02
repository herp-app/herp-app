import type { ILayoutFieldsetData } from 'herp-types';
import { LayoutFieldsetRaw } from '../layout/components/LayoutFieldset';
import { useAtomValue } from 'jotai';
import { FormLayoutFormInfoProvider, layoutElementMetaAtom, useForwardToParent } from './LayoutFormInfoContext';
import LayoutRegion from './LayoutRegion';
import EmptyFieldsCount from './EmptyFieldsCount';

/**
 * @file The fieldset layout element: a titled (optionally collapsible) container with its own
 * container scope, an optional icon and description, and a header badge made of the source's badge
 * (e.g. a form's error counter) and the platform's "+N empty" count of the fields hidden inside it.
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

    return (
        <LayoutFieldsetRaw
            _hid=""
            label={props.label}
            icon={props.icon}
            description={props.description}
            variant={props.variant}
            labelVariant={props.labelVariant}
            collapsible={props.collapsible}
            defaultOpen={props.defaultOpen}
            iconExpanded={props.iconExpanded}
            iconCollapsed={props.iconCollapsed}
            hideToggleIcon={props.hideToggleIcon}
            badge={<>{meta.badge}<EmptyFieldsCount /></>}
        >
            <LayoutRegion region={props.region} slotMap={slotMap} />
        </LayoutFieldsetRaw>
    );
}
