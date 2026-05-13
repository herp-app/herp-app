import React, { createContext, useContext, useMemo, useState } from 'react';

/**
 * Cross-component selection state for designers (e.g. which layout node is
 * selected, which field is being edited). Deliberately kept out of HistoryContext
 * — undoing a value change should not move the cursor.
 */
export interface Selection {
    elementPath?: (string | number)[];
    fieldHid?: string;
    layoutHid?: string;
    activeSubLayout?: string;
}

interface SelectionContextValue {
    selection: Selection;
    setSelection: (next: Selection | ((prev: Selection) => Selection)) => void;
}

const SelectionCtx = createContext<SelectionContextValue | null>(null);

export function SelectionProvider({ children, initial }: { children: React.ReactNode; initial?: Selection }) {
    const [selection, setSelection] = useState<Selection>(initial ?? {});
    const value = useMemo<SelectionContextValue>(() => ({ selection, setSelection }), [selection]);
    return <SelectionCtx.Provider value={value}>{children}</SelectionCtx.Provider>;
}

export function useSelection(): SelectionContextValue {
    const ctx = useContext(SelectionCtx);
    if (!ctx) throw new Error('useSelection must be used within SelectionProvider');
    return ctx;
}

/** Null-safe variant for components that can run inside or outside a
 *  SelectionProvider (e.g. shared layout components that are used
 *  both by Form/Display designers and standalone LayoutDesigner). */
export function useSelectionOptional(): SelectionContextValue | null {
    return useContext(SelectionCtx);
}
