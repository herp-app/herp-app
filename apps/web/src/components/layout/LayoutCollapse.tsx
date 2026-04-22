import type { ILayoutCollapseData } from 'herp-types';
import { useMemo } from 'react';
import { getUntrackedObject } from 'react-tracked';
import { LayoutFieldsetRaw } from '../layout/components/LayoutFieldset';
import { useAtomValue, useSetAtom } from 'jotai';
import { FormLayoutFormInfoProvider, layoutFormInfoAtom, addPathAtom } from './LayoutFormInfoContext';
import { useFormState } from '../forms/formContext/FormContext';
import LayoutRegion from './LayoutRegion';

type Props = {
    data: ILayoutCollapseData;
    slotMap: Map<string, React.ReactNode>;
};

export default function LayoutCollapse({ data, slotMap }: Props) {
    const parentAddPath = useSetAtom(addPathAtom);
    const untrackedData = getUntrackedObject(data) ?? data;
    const { title, defaultOpen, region } = untrackedData.props;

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
    const formState = useFormState();

    const errors: number = useMemo(() => {
        const renderedFields = getUntrackedObject(formState)?.renderedFields;
        let errors = 0;
        if (renderedFields) {
            for (const path of childrenFieldPath) {
                if (renderedFields[path] && renderedFields[path].error && !renderedFields[path].excluded) {
                    errors++;
                }
            }
        }
        return errors;
    }, [formState, childrenFieldPath]);

    return (
        <LayoutFieldsetRaw _hid="" label={title} collapsed={!defaultOpen} errors={errors} labelComponent="subtitle1">
            <LayoutRegion region={region} slotMap={slotMap} />
        </LayoutFieldsetRaw>
    );
}
