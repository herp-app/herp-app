import type { ILayoutCollapseData } from 'herp-types';
import { useMemo } from 'react';
import { LayoutFieldsetRaw } from '../layout/components/LayoutFieldset';
import { useAtomValue, useSetAtom } from 'jotai';
import { FormLayoutFormInfoProvider, layoutFormInfoAtom, addPathAtom } from './LayoutFormInfoContext';
import { useFormAllFields } from '../forms/formContext/FormContext';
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
    const { childrenFieldPath } = useAtomValue(layoutFormInfoAtom);
    const renderedFields = useFormAllFields();

    const errors: number = useMemo(() => {
        let errors = 0;
        for (const path of childrenFieldPath) {
            if (renderedFields[path] && renderedFields[path].error && !renderedFields[path].excluded) {
                errors++;
            }
        }
        return errors;
    }, [renderedFields, childrenFieldPath]);

    return (
        <LayoutFieldsetRaw _hid="" label={title} collapsed={!defaultOpen} errors={errors} labelComponent="subtitle1">
            <LayoutRegion region={region} slotMap={slotMap} />
        </LayoutFieldsetRaw>
    );
}
