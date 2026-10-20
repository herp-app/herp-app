import { useEffect } from "react";

/**
 * @file `useAutofocusFirstField`: puts the caret into the first editable field of a freshly
 * opened task form, so typing — or a keyboard-wedge (USB) barcode scanner — goes straight into
 * the form. Waits for the form's fields to mount, never steals focus from a field the user
 * already chose, and gives up after a short while.
 */

/** Not focusable by the user: MUI's native helper inputs (e.g. a Select's) are aria-hidden with
 *  tabindex -1. */
const USER_FOCUSABLE = ':not([disabled]):not([readonly]):not([aria-hidden="true"]):not([tabindex="-1"])';

/** Editable inputs, in document order (hidden, disabled, read-only and helper inputs skipped). */
export const AUTOFOCUS_FIELD_SELECTOR = [
    `input:not([type="hidden"])${USER_FOCUSABLE}`,
    `textarea${USER_FOCUSABLE}`,
].join(", ");

/** Elements that already hold the user's own focus choice. */
const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable="true"]';

/** How long the hook waits for the form's fields to appear. */
const AUTOFOCUS_WAIT_MS = 3000;

/** The user (or another component) already put the focus into a field of `container`. */
function hasFieldFocus(container: HTMLElement): boolean {
    const active = container.ownerDocument.activeElement;
    return active instanceof HTMLElement && container.contains(active) && active.matches(EDITABLE_SELECTOR);
}

/**
 * Focuses the first editable field inside `container` once per `resetKey` (e.g. the task hid).
 * `container` is a state-held element (callback ref), so a portal-mounted dialog content works
 * too. `enabled: false` (e.g. no form shown) does nothing.
 */
export default function useAutofocusFirstField(container: HTMLElement | null, enabled: boolean, resetKey?: string): void {
    useEffect(() => {
        if (!container || !enabled) return undefined;

        const tryFocus = (): boolean => {
            if (hasFieldFocus(container)) return true;
            const target = container.querySelector<HTMLElement>(AUTOFOCUS_FIELD_SELECTOR);
            if (!target) return false;
            target.focus();
            return true;
        };
        if (tryFocus()) return undefined;

        // The form renders its widgets after the dialog — wait for the first field.
        const observer = new MutationObserver(() => {
            if (tryFocus()) observer.disconnect();
        });
        observer.observe(container, { childList: true, subtree: true });
        const timeout = setTimeout(() => observer.disconnect(), AUTOFOCUS_WAIT_MS);
        return () => {
            observer.disconnect();
            clearTimeout(timeout);
        };
    }, [container, enabled, resetKey]);
}
