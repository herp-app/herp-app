import type { ILayoutFieldsetData } from 'herp-types';
import { LayoutFieldsetRaw } from '../layout/components/LayoutFieldset';
import { useAtomValue, useSetAtom } from 'jotai';
import { FormLayoutFormInfoProvider, layoutElementMetaAtom, addPathAtom } from './LayoutFormInfoContext';
import LayoutRegion from './LayoutRegion';

type Props = {
    data: ILayoutFieldsetData;
    slotMap: Map<string, React.ReactNode>;
};

export default function LayoutFieldset({ data, slotMap }: Props) {
    const parentAddPath = useSetAtom(addPathAtom);

    return (
        <FormLayoutFormInfoProvider onDispatch={(action) => {
            if (action.type === "ADD_PATH") setTimeout(() => parentAddPath(action.pathId), 10);
        }}>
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
            variant={props.variant}
            labelVariant={props.labelVariant}
            collapsible={props.collapsible}
            defaultOpen={props.defaultOpen}
            iconExpanded={props.iconExpanded}
            iconCollapsed={props.iconCollapsed}
            hideToggleIcon={props.hideToggleIcon}
            badge={meta.badge}
        >
            <LayoutRegion region={props.region} slotMap={slotMap} />
        </LayoutFieldsetRaw>
    );
}
