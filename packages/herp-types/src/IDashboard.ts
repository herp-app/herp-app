import type { HerpId, IValues } from "./types.js";
import type { LayoutField } from "./ILayout.js";

/** @file The dashboard config contract: a saved layout of standalone elements, bound to no entity. */

/**
 * A Dashboard is a saved layout configuration hosting standalone layout
 * elements (`text`, `display`, `view`, `embeddedLayout`) without binding
 * to any entity or content record. Unlike `IDisplay`, there is no
 * `entity` field — the dashboard does not host entity fields and is not
 * the place to design field UIs.
 *
 * Reached at runtime via menu **Link** items (Actions are the menu kind
 * that carries a `contentId`; dashboards don't need one). Display
 * elements inside the dashboard hardcode their own `displayReference` +
 * `contentId` and each resolves itself at runtime.
 */
export interface IDashboard extends IValues {
    _hid: HerpId;
    type: "dashboard";
    bundle: string;
    name: string;
    label: string;
    description?: string;
    layouts?: LayoutField;
}
