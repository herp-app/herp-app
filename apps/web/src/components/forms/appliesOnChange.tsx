import { createContext, useContext } from "react";

/**
 * @file Whether the enclosing form applies a change at once (a designer panel, the kanban sidebar's
 * autosave) or saves it later through a submit (a record form with its Save button). Widgets read it
 * through {@link useAppliesOnChange}: a boolean is a switch where a change takes effect at once and a
 * checkbox where it is saved later (handover 10.5, designer 2026-11-19). Each Form provides its own
 * value: the host's explicit choice, else "later" when it has a submit, else the enclosing form's way
 * (a nested form, e.g. a document's values), else "at once" at the root. Outside any form (previews)
 * it is "later".
 */

/** The enclosing form's way; undefined outside any form. */
export const AppliesOnChangeContext = createContext<boolean | undefined>(undefined);

/** Whether a change in the current form takes effect at once; false outside any form. */
export function useAppliesOnChange(): boolean {
    return useContext(AppliesOnChangeContext) ?? false;
}

/** The way of one form: explicit choice, else submit means later, else the enclosing way, else at once. */
export function resolveAppliesOnChange({ explicit, hasSubmit, enclosing }: {
    explicit: boolean | undefined;
    hasSubmit: boolean;
    enclosing: boolean | undefined;
}): boolean {
    if (explicit !== undefined) return explicit;
    if (hasSubmit) return false;
    return enclosing ?? true;
}
