import type React from "react";

/**
 * @file Whether a click on an entry (a table row, a list + detail entry) is the entry's own, so it
 * may open or toggle it — and not a click meant for something inside it: a control, a portal the
 * entry renders as its React child, or the end of a text selection.
 */

/** Elements whose click is their own, not the entry's around them. */
const CONTROLS = [
    "a[href]", "button", "input", "select", "textarea", "label", "summary",
    "[contenteditable='']", "[contenteditable='true']",
    "[role='button']", "[role='link']", "[role='checkbox']", "[role='radio']", "[role='switch']",
    "[role='menuitem']", "[role='option']", "[role='tab']", "[role='textbox']", "[role='combobox']", "[role='slider']",
].join(", ");

/** True when the document has a text selection that starts or ends inside the element. */
function hasTextSelectionIn(element: HTMLElement): boolean {
    const selection = element.ownerDocument.getSelection();
    if (!selection || selection.isCollapsed || selection.toString().trim() === "") return false;
    return [selection.anchorNode, selection.focusNode].some((node) => node !== null && element.contains(node));
}

/**
 * True when a click (or a middle click) on an entry is the entry's own. It is not when it comes
 * from a control inside the entry (a link, a button, an input …; the entry itself may be a button),
 * from a portal the entry renders as its React child (a dialog or a menu: React events bubble
 * through portals, the DOM does not hold them), or when a single click ends a text selection inside
 * the entry, so a user can copy from it. A double-click selects a word first and still counts, so
 * a picker's double-click keeps working.
 */
export function isOwnEntryClick(event: React.MouseEvent<HTMLElement>): boolean {
    const entry = event.currentTarget;
    const target = event.target;
    if (!(target instanceof Element) || !entry.contains(target)) return false;
    const control = target.closest(CONTROLS);
    if (control && control !== entry && entry.contains(control)) return false;
    if (event.detail <= 1 && hasTextSelectionIn(entry)) return false;
    return true;
}
