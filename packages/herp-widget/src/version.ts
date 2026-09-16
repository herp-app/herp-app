/**
 * The version of the runtime contract (`HerpWidgetRuntime`) the host web app provides. Bumped on a
 * breaking change of the contract; a widget bundle exports the version it was built against as
 * `widgetApiVersion`, and the host refuses to render a widget whose major differs from its own.
 */
export const HERP_WIDGET_API_VERSION = "1.1.0";

/** The major part of a semver string; NaN when it is not one. */
export function apiMajor(version: string): number {
    return Number(version.split(".")[0]);
}
