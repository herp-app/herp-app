import { createContext, useContext } from "react";

/**
 * @file Per-layout slot state the dispatcher (`Layout`) hands to its structural elements: which
 * slots lost every placement because their fields are empty and hidden (such a slot renders no
 * wrapper box), whether this layout hides empty fields at all (fieldsets show "+N empty" then), and
 * which slots have a placement at all (a card whose slots have none is left out).
 */

export interface ILayoutSlotState {
    /** Slots whose every placement was dropped as an empty field. Slots empty for any other reason
     *  (conditions, missing fields) are not listed and keep their box. */
    emptiedSlots: ReadonlySet<string>;
    /** True while this layout hides empty fields (host hides them and the viewer did not ask to see them). */
    hidingEmpty: boolean;
    /** Slots with at least one placement in the layout's slot list or a code override, whatever
     *  their conditions say. A fieldset or collapse none of whose slots is listed renders nothing.
     *  Absent outside a layout dispatcher: nothing is known, so nothing is left out. */
    placedSlots?: ReadonlySet<string>;
}

const NO_SLOTS: ReadonlySet<string> = new Set<string>();

export const LayoutSlotStateContext = createContext<ILayoutSlotState>({ emptiedSlots: NO_SLOTS, hidingEmpty: false });
LayoutSlotStateContext.displayName = "LayoutSlotStateContext";

/** The slot state of the nearest layout. */
export function useLayoutSlotState(): ILayoutSlotState {
    return useContext(LayoutSlotStateContext);
}
