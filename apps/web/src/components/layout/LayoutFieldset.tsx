import type { ILayoutFieldsetData } from 'herp-types';
import { useMemo } from 'react';
import { LayoutFieldsetRaw } from '../layout/components/LayoutFieldset';
import { useAtomValue, useSetAtom } from 'jotai';
import { FormLayoutFormInfoProvider, layoutFormInfoAtom, addPathAtom } from './LayoutFormInfoContext';
import { useFormAllFields } from '../forms/formContext/FormContext';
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
        <LayoutFieldsetRaw _hid="" label={label} errors={errors}>
            <LayoutRegion region={region} slotMap={slotMap} />
        </LayoutFieldsetRaw>
    );
}
