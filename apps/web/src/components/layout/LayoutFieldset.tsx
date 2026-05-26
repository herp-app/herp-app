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
    const { label } = data.props;
    const { region } = data.props;

    return (
        <FormLayoutFormInfoProvider onDispatch={(action) => {
            if (action.type === "ADD_PATH") setTimeout(() => parentAddPath(action.pathId), 10);
        }}>
            <FieldsetWithErrors label={label} region={region} slotMap={slotMap} />
        </FormLayoutFormInfoProvider>
    );
}

type FieldsetWithErrorsProps = {
    label: string;
    region: import('herp-types').ILayoutRegion;
    slotMap: Map<string, React.ReactNode>;
};

function FieldsetWithErrors({ label, region, slotMap }: FieldsetWithErrorsProps) {
    const meta = useAtomValue(layoutElementMetaAtom);

    return (
        <LayoutFieldsetRaw _hid="" label={label} badge={meta.badge}>
            <LayoutRegion region={region} slotMap={slotMap} />
        </LayoutFieldsetRaw>
    );
}
