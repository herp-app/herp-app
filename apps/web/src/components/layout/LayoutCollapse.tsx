import type { ILayoutCollapseData } from 'herp-types';
import { LayoutFieldsetRaw } from '../layout/components/LayoutFieldset';
import { useAtomValue, useSetAtom } from 'jotai';
import { FormLayoutFormInfoProvider, layoutElementMetaAtom, addPathAtom } from './LayoutFormInfoContext';
import LayoutRegion from './LayoutRegion';

type Props = {
    data: ILayoutCollapseData;
    slotMap: Map<string, React.ReactNode>;
};

export default function LayoutCollapse({ data, slotMap }: Props) {
    const parentAddPath = useSetAtom(addPathAtom);
    const { title, defaultOpen, region } = data.props;

    return (
        <FormLayoutFormInfoProvider onDispatch={(action) => {
            if (action.type === "ADD_PATH") setTimeout(() => parentAddPath(action.pathId), 10);
        }}>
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

    return (
        <LayoutFieldsetRaw _hid="" label={title} collapsed={!defaultOpen} badge={meta.badge} labelComponent="subtitle1">
            <LayoutRegion region={region} slotMap={slotMap} />
        </LayoutFieldsetRaw>
    );
}
