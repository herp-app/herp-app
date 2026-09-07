import { useAtomValue, useSetAtom } from "jotai";
import { useCallback, useMemo } from "react";
import { viewSelectedAtom, viewSelectionAtom, selectViewItemAtom, applyViewSelectionAtom } from "../ViewContext";

/**
 * The selection mode of the surrounding view, derived once for every control
 * that renders it (table cells, cards, the status bar):
 *   - `active`   — the view is in selection mode (host-injected or user-started)
 *   - `single`   — `max === 1`: radio semantics, no status bar
 *   - `multiple` — everything else in selection mode
 */
export function useViewSelection() {
    const state = useAtomValue(viewSelectionAtom);
    const selected = useAtomValue(viewSelectedAtom);
    const selectItem = useSetAtom(selectViewItemAtom);
    const applyItem = useSetAtom(applyViewSelectionAtom);

    const active = !!state;
    const single = state?.options.max === 1;
    const multiple = active && !single;
    const max = state?.options.max;
    const min = state?.options.min;
    // Single mode never blocks: picking another entry moves the selection.
    const limitReached = multiple && !!max && selected.length >= max;
    const host = !!state?.host;

    const isSelected = useCallback((hid: string) => selected.includes(hid), [selected]);
    const toggle = useCallback((hid: string) => selectItem(hid), [selectItem]);
    /** Double-click: select the entry (never toggle) and let the host apply. */
    const apply = useCallback((hid: string) => applyItem(hid), [applyItem]);

    /**
     * The click handler of an entry in selection mode: the first click of a
     * sequence toggles, a double-click selects and applies. Returns false when
     * the view is not in selection mode, so the caller runs its normal action.
     */
    const onEntryClick = useCallback((hid: string, detail: number): boolean => {
        if (!state) return false;
        if (detail === 2) {
            applyItem(hid);
            return true;
        }
        if (detail > 2) return true;
        if (selected.includes(hid) || !limitReached) {
            selectItem(hid);
        }
        return true;
    }, [state, selected, limitReached, selectItem, applyItem]);

    return useMemo(() => ({
        state, selected, active, single, multiple, min, max, limitReached, host, isSelected, toggle, apply, onEntryClick,
    }), [state, selected, active, single, multiple, min, max, limitReached, host, isSelected, toggle, apply, onEntryClick]);
}

export type ViewSelection = ReturnType<typeof useViewSelection>;
