import React from 'react';
import { atom, useSetAtom } from 'jotai';
import { ScopeProvider } from 'jotai-scope';

export interface ILayoutFormInfos {
    childrenFieldPath: Array<string>;
}

type ActionAddPath = {
    type: "ADD_PATH";
    pathId: string;
}

type ActionRemovePath = {
    type: "REMOVE_PATH";
    pathId: string;
}

type Actions = ActionAddPath | ActionRemovePath;

export const layoutFormInfoAtom = atom<ILayoutFormInfos>({ childrenFieldPath: [] });
layoutFormInfoAtom.debugLabel = 'LayoutFormInfo';

/** Callback ref atom -- set by the Provider, read by action atoms.
 *  Wrapped in object because atom(fn) creates a read-only derived atom. */
const onDispatchAtom = atom<{ fn?: (action: Actions) => void }>({});

export const addPathAtom = atom(null, (get, set, pathId: string) => {
    const current = get(layoutFormInfoAtom);
    if (!current.childrenFieldPath.includes(pathId)) {
        set(layoutFormInfoAtom, {
            childrenFieldPath: [...current.childrenFieldPath, pathId],
        });
        const onDispatch = get(onDispatchAtom).fn;
        if (onDispatch) onDispatch({ type: "ADD_PATH", pathId });
    }
});
addPathAtom.debugLabel = 'LayoutFormInfo:addPath';

export const removePathAtom = atom(null, (get, set, pathId: string) => {
    const current = get(layoutFormInfoAtom);
    if (current.childrenFieldPath.includes(pathId)) {
        set(layoutFormInfoAtom, {
            childrenFieldPath: current.childrenFieldPath.filter(p => p !== pathId),
        });
        const onDispatch = get(onDispatchAtom).fn;
        if (onDispatch) onDispatch({ type: "REMOVE_PATH", pathId });
    }
});
removePathAtom.debugLabel = 'LayoutFormInfo:removePath';

const scopedAtoms = [layoutFormInfoAtom, onDispatchAtom, addPathAtom, removePathAtom];

type FormLayoutFormInfoProviderProps = {
    onDispatch?: (action: Actions) => void;
    children: React.ReactNode;
};

export function FormLayoutFormInfoProvider(props: FormLayoutFormInfoProviderProps) {
    return (
        <ScopeProvider atoms={scopedAtoms}>
            <FormLayoutFormInfoProviderInner {...props} />
        </ScopeProvider>
    );
}

function FormLayoutFormInfoProviderInner({ onDispatch, children }: FormLayoutFormInfoProviderProps) {
    const setOnDispatch = useSetAtom(onDispatchAtom);

    // Keep onDispatch callback in sync
    React.useEffect(() => {
        setOnDispatch({ fn: onDispatch });
    }, [onDispatch, setOnDispatch]);

    return <>{children}</>;
}
