/** @file The version of the widget runtime contract, and how a host reads its major. */

/**
 * The version of the runtime contract (`HerpWidgetRuntime`) the host web app provides. Bumped on a
 * breaking change of the contract; a widget bundle exports the version it was built against as
 * `widgetApiVersion`, and the host refuses to render a widget whose major differs from its own.
 * 1.4.0: a widget styles itself with CSS Modules, bundled into its JS by `herp-widget/vite`.
 * 1.5.0: `herp-times` is a shared module and the runtime has `useDisplayTimeZone`.
 * 1.6.0: the runtime has `appFetch`, a fetch against an app's API for answers that arrive in pieces,
 *        and `PalettePanelProps` is the contract of a panel an app opens in the search palette
 *        (with `setResume`, the row that leads back to the panel).
 * 1.7.0: widget channels, `useContextChannel` and `useSetContextChannel`: a namespaced key in the
 *        data context through which widgets of different apps share a passing state.
 */
export const HERP_WIDGET_API_VERSION = "1.7.0";

/** The major part of a semver string; NaN when it is not one. */
export function apiMajor(version: string): number {
    return Number(version.split(".")[0]);
}
