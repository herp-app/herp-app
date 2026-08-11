import React, { createContext, useContext, useRef, useCallback, useMemo } from 'react';

/**
 * Coordination barrier between fields that still need to compute a value and the
 * collaboration flush that pushes a patch to the server.
 *
 * A derived field (e.g. the machine-name that follows a label) writes its value
 * one render AFTER the edit that triggered it. Without coordination the edit
 * ships a patch with the derived field still stale, and that intermediate
 * snapshot is echoed back over the newer value — the field flickers.
 *
 * A field registers a token while it has pending compute work; the flush waits
 * until the barrier is empty and then ships ONE settled patch. The store is a
 * plain ref (not an atom) so `add`/`remove` are visible synchronously within the
 * same commit — before the passive `useFormOnChange` effect reads it.
 */
export type FormComputeBarrier = {
    add: (token: string) => void;
    remove: (token: string) => void;
    isEmpty: () => boolean;
    /** Notified whenever the barrier transitions to empty. Returns an unsubscribe. */
    subscribe: (callback: () => void) => () => void;
};

const noopBarrier: FormComputeBarrier = {
    add: () => {},
    remove: () => {},
    isEmpty: () => true,
    subscribe: () => () => {},
};

const FormComputeBarrierContext = createContext<FormComputeBarrier>(noopBarrier);

export function FormComputeBarrierProvider({ children }: { children: React.ReactNode }) {
    const pending = useRef<Set<string>>(new Set());
    const subscribers = useRef<Set<() => void>>(new Set());

    const barrier = useMemo<FormComputeBarrier>(() => ({
        add: (token) => {
            pending.current.add(token);
        },
        remove: (token) => {
            if (pending.current.delete(token) && pending.current.size === 0) {
                for (const cb of subscribers.current) cb();
            }
        },
        isEmpty: () => pending.current.size === 0,
        subscribe: (callback) => {
            subscribers.current.add(callback);
            return () => { subscribers.current.delete(callback); };
        },
    }), []);

    return (
        <FormComputeBarrierContext.Provider value={barrier}>
            {children}
        </FormComputeBarrierContext.Provider>
    );
}

export function useFormComputeBarrier(): FormComputeBarrier {
    return useContext(FormComputeBarrierContext);
}
