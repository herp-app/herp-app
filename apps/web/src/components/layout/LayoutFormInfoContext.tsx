import React from 'react';
import { atom, useSetAtom } from 'jotai';
import { ScopeProvider } from 'jotai-scope';

/**
 * @file The form info of a layout container. Each container (tabs, fieldset, collapse) has its own
 * scope with the paths of the fields inside it, and can pass each new path on to the container
 * around it. An error badge of a container reads these paths. The pass-on callback is set before
 * the fields inside register their paths, so the first paths are passed on too.
 */

export interface ILayoutFormInfos {
    childrenFieldPath: Array<string>;
}

/** Metadata published by an outer source (Form, Display, Dashboard, ...) for layout containers to render.
 *  The layout container does not interpret the content; it just renders `badge` next to its header. The
 *  same node is rendered inside each container's own scope, so the node can use `layoutFormInfoAtom` to
 *  see THAT container's child paths and compute per-container details (e.g. error counts) on its own. */
export interface ILayoutElementMeta {
    /** ReactNode rendered next to the layout container's header. Source-side concern (e.g. Form ships an
     *  ErrorCounter that counts per-container errors). Layout never inspects what's inside. */
    badge?: React.ReactNode;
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

/** Non-scoped global atom: any consumer (typically `LayoutElementBridge`) publishes a metadata bundle
 *  whose `badge` is a ReactNode rendered next to layout container headers. The badge component is
 *  written ONCE here; each layout container that renders it gets its own React instance — when that
 *  instance reads the locally-scoped `layoutFormInfoAtom`, it sees only its own container's child paths,
 *  so per-container computations (e.g. error counts) work without the layout knowing about them. */
export const layoutElementMetaAtom = atom<ILayoutElementMeta>({});
layoutElementMetaAtom.debugLabel = 'LayoutElementMeta';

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

/** Domain-neutral alias. Prefer this name in new code (Display, Dashboard, etc.); the
 *  legacy `FormLayoutFormInfoProvider` name remains available for existing consumers. */
export const LayoutElementProvider = FormLayoutFormInfoProvider;

function FormLayoutFormInfoProviderInner({ onDispatch, children }: FormLayoutFormInfoProviderProps) {
    const setOnDispatch = useSetAtom(onDispatchAtom);

    // Keep onDispatch callback in sync. A layout effect runs before the normal effects of the
    // children, so it is set before a field registers its path on mount.
    React.useLayoutEffect(() => {
        setOnDispatch({ fn: onDispatch });
    }, [onDispatch, setOnDispatch]);

    return <>{children}</>;
}
