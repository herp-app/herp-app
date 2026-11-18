import React from 'react';
import { atom, useSetAtom } from 'jotai';
import { ScopeProvider } from 'jotai-scope';

/**
 * @file Scoped per-container channel of the layout containers (fieldset, tab, collapse): each
 * container opens its own scope, collects the field paths rendered inside it (`ADD_PATH`) and the
 * paths of fields hidden there as empty (`SET_EMPTY`), and forwards both to its parent container
 * (`useForwardToParent`). Source-supplied badges (a form's error counter) and the platform's
 * "+N empty" count read the container's own lists. The pass-on callback is set before the fields
 * inside register their paths, so the first paths are passed on too.
 */

export interface ILayoutFormInfos {
    childrenFieldPath: Array<string>;
    /** Paths of the fields inside this container that are hidden because they are empty. */
    emptyFieldPath: Array<string>;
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

type ActionSetEmpty = {
    type: "SET_EMPTY";
    pathId: string;
    empty: boolean;
}

export type Actions = ActionAddPath | ActionRemovePath | ActionSetEmpty;

export const layoutFormInfoAtom = atom<ILayoutFormInfos>({ childrenFieldPath: [], emptyFieldPath: [] });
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
            ...current,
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
            ...current,
            childrenFieldPath: current.childrenFieldPath.filter(p => p !== pathId),
        });
        const onDispatch = get(onDispatchAtom).fn;
        if (onDispatch) onDispatch({ type: "REMOVE_PATH", pathId });
    }
});
removePathAtom.debugLabel = 'LayoutFormInfo:removePath';

/** Marks a field path as hidden-because-empty in this container (or clears the mark) and forwards
 *  the change to the parent container, so an outer fieldset counts its nested empty fields too. */
export const setPathEmptyAtom = atom(null, (get, set, payload: { pathId: string; empty: boolean }) => {
    const { pathId, empty } = payload;
    const current = get(layoutFormInfoAtom);
    const listed = current.emptyFieldPath.includes(pathId);
    if (listed === empty) return;
    set(layoutFormInfoAtom, {
        ...current,
        emptyFieldPath: empty
            ? [...current.emptyFieldPath, pathId]
            : current.emptyFieldPath.filter(p => p !== pathId),
    });
    const onDispatch = get(onDispatchAtom).fn;
    if (onDispatch) onDispatch({ type: "SET_EMPTY", pathId, empty });
});
setPathEmptyAtom.debugLabel = 'LayoutFormInfo:setPathEmpty';

const scopedAtoms = [layoutFormInfoAtom, onDispatchAtom, addPathAtom, removePathAtom, setPathEmptyAtom];

/** The `onDispatch` of a nested container's provider: forwards its child paths (`ADD_PATH`, deferred
 *  as before) and its empty-field marks (`SET_EMPTY`) to the container this hook is called in.
 *  Call it OUTSIDE the nested provider, so the setters resolve to the parent scope. Stable. */
export function useForwardToParent(): (action: Actions) => void {
    const parentAddPath = useSetAtom(addPathAtom);
    const parentSetPathEmpty = useSetAtom(setPathEmptyAtom);
    return React.useCallback((action: Actions) => {
        if (action.type === "ADD_PATH") setTimeout(() => parentAddPath(action.pathId), 10);
        else if (action.type === "SET_EMPTY") parentSetPathEmpty({ pathId: action.pathId, empty: action.empty });
    }, [parentAddPath, parentSetPathEmpty]);
}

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

    // Keep onDispatch callback in sync. A layout effect: it runs before the plain effects of the
    // children (Field's addPath, LayoutEmptyFieldReporter), so their first report is forwarded too.
    React.useLayoutEffect(() => {
        setOnDispatch({ fn: onDispatch });
    }, [onDispatch, setOnDispatch]);

    return <>{children}</>;
}
