import type { ILayoutCollapseData } from 'herp-types';
import { useMemo } from 'react';
import { getUntrackedObject } from 'react-tracked';
import { LayoutFieldsetRaw } from '../layout/components/LayoutFieldset';
import { FormLayoutFormInfoProvider, useLayoutFormInfo, useLayoutFormInfoDispatch } from './LayoutFormInfoContext';
import { useFormState } from '../forms/formContext/FormContext';
import LayoutRegion from './LayoutRegion';

type Props = {
    data: ILayoutCollapseData;
    slotMap: Map<string, React.ReactNode>;
};

export default function LayoutCollapse({ data, slotMap }: Props) {
    const dispatch = useLayoutFormInfoDispatch();
    const untrackedData = getUntrackedObject(data) ?? data;
    const { title, defaultOpen, region } = untrackedData.props;

    return (
        <FormLayoutFormInfoProvider onDispatch={(action) => {
            setTimeout(() => dispatch(action), 10);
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
    const { childrenFieldPath } = useLayoutFormInfo();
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
