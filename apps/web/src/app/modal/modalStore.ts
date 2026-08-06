import type { ReactNode } from 'react';
import { atom } from 'jotai';

/**
 * Global modal system — a single stack of "modal-like" panels (configurators,
 * editors, choosers) rendered inside ONE frame by {@link ModalRoot}, with a
 * tab/breadcrumb path bar showing the open chain. Small confirmation dialogs
 * (warnings, delete confirms) stay as plain MUI `<Dialog>`s and are NOT part
 * of this stack — they're what a modal's `canClose` guard opens.
 *
 * Modals push themselves in via the declarative `<Modal>` component (or the
 * `useModal` hook) regardless of where in the tree they're rendered, so the
 * stack always reflects the real "who opened whom" order.
 */

/** Modal frame size. A preset maps to a viewport-bounded width/height; an
 *  explicit `{ width, height }` overrides. */
export type ModalSize =
    | 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'fullscreen'
    | { width?: string; height?: string };

export interface ModalEntry {
    /** Stable per-instance id (from the component's `useId`). */
    id: string;
    /** Path-bar label. */
    label: string;
    size: ModalSize;
    /** Guard run before this modal is closed (via X or a path-bar crumb).
     *  Return `false` (or a promise resolving `false`) to VETO the close — e.g.
     *  the modal shows its own unsaved-changes dialog and resolves on the
     *  user's choice. `undefined` → always closable. NOT run for Apply. */
    canClose?: () => boolean | Promise<boolean>;
    /** Primary "Apply" action. The owner typically commits + closes (sets its
     *  own `open` to false). */
    onApply?: () => void;
    /** Close-without-apply (the X / crumb). The owner typically just closes. */
    onClose?: () => void;
    applyLabel?: string;
    showApply: boolean;
    showClose: boolean;
    /** Whether a click on the backdrop closes this modal (default true). The *top* modal decides —
     *  it is the one such a click would tear down. `false` for modals that are a window onto a
     *  running process or hold state a stray click outside must not destroy. */
    closeOnBackdrop: boolean;
    /** Extra path-bar actions (icon buttons etc.), rendered left of Apply —
     *  e.g. the asset viewer's download button. */
    actions?: ReactNode;
    /** Portal target — the slot `<div>` ModalRoot renders for this entry. The
     *  `<Modal>` renders its children into it, so content lives in the modal's
     *  own React tree (state survives becoming inactive) while displaying in
     *  the shared frame. */
    container: HTMLElement | null;
}

export const modalStackAtom = atom<ModalEntry[]>([]);
modalStackAtom.debugLabel = 'Modal:stack';

/** Register (or replace) a modal entry — pushes onto the stack when new. */
export const registerModalAtom = atom(null, (get, set, entry: ModalEntry) => {
    const stack = get(modalStackAtom);
    if (stack.some((e) => e.id === entry.id)) {
        set(modalStackAtom, stack.map((e) => (e.id === entry.id ? entry : e)));
    } else {
        set(modalStackAtom, [...stack, entry]);
    }
});

/** Patch a modal entry in place (label/size/container/flags updates). */
export const updateModalAtom = atom(null, (get, set, patch: Partial<ModalEntry> & { id: string }) => {
    const stack = get(modalStackAtom);
    if (!stack.some((e) => e.id === patch.id)) return;
    set(modalStackAtom, stack.map((e) => (e.id === patch.id ? { ...e, ...patch } : e)));
});

/** Remove a modal entry (on close / unmount). */
export const unregisterModalAtom = atom(null, (get, set, id: string) => {
    set(modalStackAtom, get(modalStackAtom).filter((e) => e.id !== id));
});
