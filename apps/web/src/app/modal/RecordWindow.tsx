import type { ReactElement, ReactNode } from 'react';
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Modal, type ModalProps } from './Modal';
import { useInCentredModal } from './centredModalContext';
import { DockEntryContext, type DockEntryInfo } from './dockEntryContext';
import { InlineRecordContext } from './inlineRecordContext';

/**
 * @file Record windows that dock beside their page (designer 2026-12-04, version E of the record
 * window proposal): a record opened from a form (choose, create, edit a referenced record) opens as a
 * column right of the page, between the page and its sidebar rail, so the page stays visible and
 * editable. A deeper record opened from the column (a new address of the new customer) stacks in the
 * same column, its path at the top. The column belongs to the page (`RecordDockProvider` in the page
 * frame, `Section`): it goes and comes with its tab. Outside a page in a tab, or from a centred
 * window, `RecordWindow` is the centred `Modal` it replaces, with the same props.
 */

/** One record window in the column: the `Modal` entry without the size (the column has one width). */
export interface RecordDockEntry {
    id: string;
    label: string;
    /** Portal target, the column's slot for this window; `null` until the slot mounted. */
    container: HTMLElement | null;
    onApply: () => void;
    onClose: () => void;
    canClose: () => boolean | Promise<boolean>;
    applyLabel?: string;
    showApply: boolean;
    showClose: boolean;
    actions?: ReactNode;
}

/** The record column of one page: its windows, bottom first. */
export interface RecordDock {
    entries: ReadonlyArray<RecordDockEntry>;
    register: (entry: RecordDockEntry) => void;
    update: (patch: Partial<RecordDockEntry> & { id: string }) => void;
    unregister: (id: string) => void;
}

const RecordDockContext = createContext<RecordDock | null>(null);

/** Gives the page below a record column (the page frame, `Section`, in a tab). */
export function RecordDockProvider({ children }: { children: ReactNode }): ReactElement {
    const [entries, setEntries] = useState<RecordDockEntry[]>([]);
    const register = useCallback((entry: RecordDockEntry) => setEntries((current) => (
        current.some((e) => e.id === entry.id)
            ? current.map((e) => (e.id === entry.id ? { ...entry, container: e.container } : e))
            : [...current, entry]
    )), []);
    const update = useCallback((patch: Partial<RecordDockEntry> & { id: string }) => setEntries((current) => (
        current.some((e) => e.id === patch.id) ? current.map((e) => (e.id === patch.id ? { ...e, ...patch } : e)) : current
    )), []);
    const unregister = useCallback((id: string) => setEntries((current) => current.filter((e) => e.id !== id)), []);
    const value = useMemo<RecordDock>(() => ({ entries, register, update, unregister }), [entries, register, update, unregister]);
    return <RecordDockContext.Provider value={value}>{children}</RecordDockContext.Provider>;
}

/** The record column of the page around the caller; `null` outside a page in a tab. */
export function useRecordDock(): RecordDock | null {
    return useContext(RecordDockContext);
}

/** Whether the page around the caller has a record column open (its sidebar rail folds meanwhile). */
export function useRecordDockOpen(): boolean {
    return (useContext(RecordDockContext)?.entries.length ?? 0) > 0;
}

/**
 * A record window: docked as a column beside its page when the page has one and the caller is not
 * inside a centred window, else the centred `Modal`. Takes `Modal`'s props; `size` only applies to
 * the centred window.
 */
export function RecordWindow(props: ModalProps): ReactElement | null {
    const dock = useRecordDock();
    const centred = useInCentredModal();
    if (!dock || centred) return <Modal {...props} />;
    return <DockedRecord {...props} dock={dock} />;
}

/** A record window registered in the page's column; its children portal into its slot there. */
function DockedRecord({
    dock, open, label, onApply, onClose, canClose, applyLabel, showApply = true, showClose = true, actions, children,
}: ModalProps & { dock: RecordDock }): ReactElement | null {
    const id = useId();
    const { register, update, unregister } = dock;
    const container = dock.entries.find((e) => e.id === id)?.container ?? null;

    // The latest callbacks in a ref, so the entry's invokers stay stable (as in Modal).
    const callbacks = useRef<Pick<ModalProps, 'onApply' | 'onClose' | 'canClose'>>({});
    callbacks.current = { onApply, onClose, canClose };
    const invokers = useMemo(() => ({
        onApply: () => (callbacks.current.onApply ?? callbacks.current.onClose)?.(),
        onClose: () => callbacks.current.onClose?.(),
        canClose: () => (callbacks.current.canClose ? callbacks.current.canClose() : true),
    }), []);

    useEffect(() => {
        if (!open) return undefined;
        register({ id, label, container: null, ...invokers, applyLabel, showApply, showClose, actions });
        return () => unregister(id);
        // Registered once per opening; label and flags follow through `update` below.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, id]);

    useEffect(() => {
        if (open) update({ id, label, applyLabel, showApply, showClose, actions });
    }, [open, id, label, applyLabel, showApply, showClose, actions, update]);

    const depth = dock.entries.findIndex((e) => e.id === id);
    const entryInfo = useMemo<DockEntryInfo>(() => ({ id, label, depth }), [id, label, depth]);

    if (!open || !container) return null;
    return createPortal(
        <DockEntryContext.Provider value={entryInfo}>
            <InlineRecordContext.Provider value={null}>{children}</InlineRecordContext.Provider>
        </DockEntryContext.Provider>,
        container,
    );
}
