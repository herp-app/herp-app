import type { ReactNode } from 'react';
import { useCallback, useEffect, useId, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useAtomValue, useSetAtom } from 'jotai';
import {
    modalStackAtom, registerModalAtom, unregisterModalAtom, updateModalAtom,
    type ModalSize,
} from './modalStore';
import { CentredModalContext } from './centredModalContext';
import { DockEntryContext } from './dockEntryContext';
import { InlineRecordContext } from './inlineRecordContext';

export interface ModalProps {
    /** When true the modal is pushed onto the global stack. Controlled by the
     *  owner (like MUI `Dialog`'s `open`). */
    open: boolean;
    /** Path-bar label (kept short — it's a breadcrumb/tab). */
    label: string;
    size?: ModalSize;
    /** Primary "Apply" action (commit + close). Defaults to `onClose`. */
    onApply?: () => void;
    /** Close-without-apply — invoked by the X and by a path-bar crumb closing
     *  this modal. The owner should flip its `open` state to false here. */
    onClose?: () => void;
    /** Guard for X / crumb closes. Return false / Promise<false> to veto. */
    canClose?: () => boolean | Promise<boolean>;
    applyLabel?: string;
    /** Show the primary Apply button (default true). */
    showApply?: boolean;
    /** Show the X close button (default true). */
    showClose?: boolean;
    /** Whether a backdrop click closes this modal (default true). Set false for a modal that is a
     *  window onto a running process — an update being applied, a long import — where a stray
     *  click outside must not disconnect the watcher. X, Escape and crumbs still close (through
     *  `canClose`). */
    closeOnBackdrop?: boolean;
    /** Extra path-bar actions rendered left of Apply (icon buttons etc.). */
    actions?: ReactNode;
    children: ReactNode;
}

/**
 * Declarative entry point for the global modal system. Drop-in replacement for
 * a "modal-like" MUI `<Dialog>`: it registers itself into the shared stack and
 * portals its children into {@link ModalRoot}'s frame. Nesting is automatic —
 * a `<Modal>` rendered inside another modal's content just pushes another
 * entry, extending the path bar.
 */
export function Modal({
    open, label, size = 'lg', onApply, onClose, canClose,
    applyLabel, showApply = true, showClose = true, closeOnBackdrop = true, actions, children,
}: ModalProps) {
    const id = useId();
    const register = useSetAtom(registerModalAtom);
    const update = useSetAtom(updateModalAtom);
    const unregister = useSetAtom(unregisterModalAtom);
    const stack = useAtomValue(modalStackAtom);
    const container = stack.find((e) => e.id === id)?.container ?? null;

    // Keep the latest callbacks in a ref so the entry's invokers stay stable
    // (no re-register churn) while always calling the current handlers.
    const cbRef = useRef<Pick<ModalProps, 'onApply' | 'onClose' | 'canClose'>>({});
    cbRef.current = { onApply, onClose, canClose };
    const invokers = useMemo(() => ({
        onApply: () => (cbRef.current.onApply ?? cbRef.current.onClose)?.(),
        onClose: () => cbRef.current.onClose?.(),
        canClose: () => (cbRef.current.canClose ? cbRef.current.canClose() : true),
    }), []);

    // Register while open; unregister on close / unmount.
    useEffect(() => {
        if (!open) return;
        register({
            id, label, size,
            canClose: invokers.canClose,
            onApply: invokers.onApply,
            onClose: invokers.onClose,
            applyLabel, showApply, showClose, closeOnBackdrop, actions,
            container: null,
        });
        return () => unregister(id);
        // register/unregister are stable atom setters; invokers are stable.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, id]);

    // Sync label / size / flags when they change (cheap patch).
    useEffect(() => {
        if (!open) return;
        update({ id, label, size, applyLabel, showApply, showClose, closeOnBackdrop, actions });
    }, [open, id, label, size, applyLabel, showApply, showClose, closeOnBackdrop, actions, update]);

    if (!open || !container) return null;
    // Content of a centred modal: a record window opened from here stays centred (see RecordWindow),
    // and a form in it is in no column window and below no field.
    return createPortal(
        <CentredModalContext.Provider value>
            <DockEntryContext.Provider value={null}>
                <InlineRecordContext.Provider value={null}>{children}</InlineRecordContext.Provider>
            </DockEntryContext.Provider>
        </CentredModalContext.Provider>,
        container,
    );
}

/** Imperative escape hatch for callers without a JSX anchor. Returns `open`
 *  and `close` — the caller still renders the content via a `<Modal>` bound to
 *  the returned `open` flag, or uses `openModal` with a render fn (rare). */
export function useModal() {
    const register = useSetAtom(registerModalAtom);
    const unregister = useSetAtom(unregisterModalAtom);
    return useMemo(() => ({ register, unregister }), [register, unregister]);
}

/** Map a {@link ModalSize} to MUI Paper sizing. Presets are viewport-bounded
 *  so a modal never runs off-screen; `fullscreen` uses (almost) the whole
 *  viewport; an explicit object overrides. */
export function modalPaperSx(size: ModalSize): Record<string, unknown> {
    if (typeof size === 'object') {
        return { width: size.width ?? '80vw', height: size.height ?? '80vh', maxWidth: '96vw', maxHeight: '92vh' };
    }
    const presets: Record<string, Record<string, unknown>> = {
        xs: { width: 'min(420px, 96vw)' },
        sm: { width: 'min(600px, 96vw)' },
        md: { width: 'min(900px, 96vw)' },
        lg: { width: 'min(80vw, 1200px)', height: 'min(80vh, 820px)' },
        xl: { width: '90vw', height: '88vh' },
        fullscreen: { width: '96vw', height: '92vh' },
    };
    return { ...presets[size], maxWidth: '96vw', maxHeight: '92vh' };
}

export default Modal;
