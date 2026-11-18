import { useLayoutEffect } from "react";

/**
 * @file Mirrors the active colour mode onto `<html data-theme>`, the attribute herp-ui's tokens
 * switch on. MUI keeps reading its own theme object; this keeps herp-ui components in step with it.
 */

/** The colour modes herp-ui has token sets for. */
export type DocumentThemeMode = "light" | "dark";

/**
 * Sets `document.documentElement.dataset.theme` to `mode` and follows changes. A layout effect,
 * so the attribute is in place before the first paint and herp-ui never flashes the light tokens
 * in dark mode. The attribute stays on unmount; the next entry to mount overwrites it.
 *
 * @param mode the resolved colour mode, e.g. the MUI theme's `palette.mode`
 */
export function useDocumentTheme(mode: DocumentThemeMode): void {
    useLayoutEffect(() => {
        document.documentElement.dataset.theme = mode;
    }, [mode]);
}
