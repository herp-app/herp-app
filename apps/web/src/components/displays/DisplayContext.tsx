import React, { useRef } from 'react';
import { atom, useSetAtom } from 'jotai';
import { ScopeProvider } from 'jotai-scope';
import type { IDisplayState, ISchema, IValues, LayoutField } from 'herp-types';

// Safe default — consumers outside a `DisplayProvider` (e.g. the canvas
// preview in the DisplayDesigner / widget chooser) destructure this
// atom's value directly: `const { layouts } = useAtomValue(...)`. A
// `undefined` default would throw "Cannot destructure property 'layouts'
// of (intermediate value) as it is undefined" inside the renderer, which
// PreviewErrorBoundary surfaces as "Preview not available — (intermediate
// value)(...) is undefined".
const emptyDisplayState: IDisplayState = { schema: {}, values: { _hid: '' as unknown as IValues['_hid'] }, layouts: undefined };
export const displayStateAtom = atom<IDisplayState>(emptyDisplayState);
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
