import type { IMenu } from "herp-types";

/**
 * @file Browser convention for "open in a new tab": Cmd-click (macOS) / Ctrl-click or a middle
 * click. Used by row, card and menu actions to open their target in a new tab instead of the
 * current one, and by their tooltips to name the shortcut of the platform.
 */

type ClickLike = Pick<MouseEvent, "metaKey" | "ctrlKey" | "button">;

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** True for a Cmd/Ctrl-click or a middle click. */
export function isNewTabClick(e: ClickLike): boolean {
    return e.button === 1 || (e.button === 0 && (e.metaKey || e.ctrlKey));
}

/** True when the menu opens a page that can live in its own tab (not a delete or workflow arm, no prefill). */
export function canOpenInNewTab(menu: IMenu | undefined): boolean {
    const action = menu?.action;
    if (!action || (menu.prefill?.length ?? 0) > 0) return false;
    return !!(action.link || action.display || action.edit || action.custom);
}

/** Translation key of the tooltip hint, with the platform's modifier key. */
export const NEW_TAB_HINT = isMac ? "⌘-click: open in a new tab" : "Ctrl-click: open in a new tab";

/**
 * A middle press starts the browser's auto-scroll instead of the auxclick; prevent it where a
 * middle click opens a new tab.
 */
export function preventMiddleScroll(e: React.MouseEvent, enabled: boolean): void {
    if (enabled && e.button === 1) e.preventDefault();
}
