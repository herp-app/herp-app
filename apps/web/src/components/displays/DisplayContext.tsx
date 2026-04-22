import React, { useRef } from 'react';
import { atom, useSetAtom } from 'jotai';
import { ScopeProvider } from 'jotai-scope';
import type { IDisplayState, ISchema, IValues, LayoutField } from 'herp-types';

export const displayStateAtom = atom<IDisplayState>(undefined as unknown as IDisplayState);
displayStateAtom.debugLabel = 'Display';

const scopedAtoms = [displayStateAtom];

type DisplayProviderProps = {
    schema: ISchema;
    values: IValues;
    layouts?: LayoutField;
    children: React.ReactNode;
};

export function DisplayProvider(props: DisplayProviderProps) {
    return (
        <ScopeProvider atoms={scopedAtoms}>
            <DisplayProviderInner {...props} />
        </ScopeProvider>
    );
}

function DisplayProviderInner({ schema, values, layouts, children }: DisplayProviderProps) {
    const setState = useSetAtom(displayStateAtom);
    const initialized = useRef(false);
    if (!initialized.current) {
        initialized.current = true;
        setState({ schema, values, layouts });
    }
    return <>{children}</>;
}
