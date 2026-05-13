import { HerpId, IValues } from "./general.js";

// ── Grid ──────────────────────────────────────────────────────────────
export type LayoutGridSpan = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;
export type LayoutGapSize = "none" | "xs" | "sm" | "md" | "lg" | "xl";
export type LayoutLayoutMode = "stack" | "grid";

// ── Region ────────────────────────────────────────────────────────────
export interface ILayoutRegion {
    id: string;
    layout: LayoutLayoutMode;
    columns?: Array<{ span: LayoutGridSpan }>;
    gap?: LayoutGapSize;
    elements: Array<ILayoutElement>;
}

// ── Element data (inner content of each block key) ───────────────────

export interface ILayoutSlotData {
    id: string;
    layout?: LayoutLayoutMode;
    columns?: Array<{ span: LayoutGridSpan }>;
    gap?: LayoutGapSize;
}

export interface ILayoutHeadingData {
    id: string;
    props: {
        text: string;
        level: number;
    };
}

export interface ILayoutRegionData extends ILayoutRegion {}

export interface ILayoutTabsData {
    id: string;
    props: {
        defaultTab?: string;
        tabs: Array<{
            id: string;
            label: string;
            region: ILayoutRegion;
        }>;
    };
}

export interface ILayoutCollapseData {
    id: string;
    props: {
        title: string;
        defaultOpen?: boolean;
        region: ILayoutRegion;
    };
}

export interface ILayoutFieldsetData {
    id: string;
    props: {
        label: string;
        region: ILayoutRegion;
    };
}

export interface ILayoutFixToTopData {
    id: string;
    props: {
        region: ILayoutRegion;
    };
}

// ── Element (FieldBlock format: exactly one key = block type) ────────

export type ILayoutElement =
    | { slot: ILayoutSlotData }
    | { heading: ILayoutHeadingData }
    | { region: ILayoutRegionData }
    | { tabs: ILayoutTabsData }
    | { collapse: ILayoutCollapseData }
    | { fieldset: ILayoutFieldsetData }
    | { fixToTop: ILayoutFixToTopData };

// ── Root document ─────────────────────────────────────────────────────
export interface ILayout extends IValues {
    type: "layout";
    bundle: string;
    name: string;
    label: string;
    template?: boolean;
    root: ILayoutRegion;
}

// ── Slot-Mapping (used where a layout is consumed) ───────────────────
export interface ILayoutSlotMapping {
    slotId: string;
    element: HerpId | IValues;
    widget?: any;
}

export interface ILayoutConfiguration {
    layout: ILayout;
    for?: HerpId;
    slots: Array<ILayoutSlotMapping>;
}

export type LayoutField = Array<ILayoutConfiguration>;

/**
 * Per-host-form widget override. A flat list of `{ element, widget }` pairs
 * lives on each Form / Display (`widgetOverrides[]`) and lets the renderer
 * swap which widget renders a given field — keyed by the field's `_hid`,
 * regardless of how deeply nested the field is in the rendered tree.
 *
 * Replaces the older twin mechanisms (`ILayoutConfiguration.for` for
 * per-host sub-layouts, `ILayoutSlotMapping.widget` for per-slot widget
 * overrides). See `notes/WIDGET_OVERRIDES_MIGRATION.md`.
 *
 * The override widget can itself carry `configuration.layout` to bring
 * its own internal layout — that's how sub-layout variation rides along
 * without a separate mechanism.
 */
export interface IWidgetOverride {
    /** Hid of the field this override targets. */
    element: HerpId;
    /** Hid of the FieldWidget to render `element` with instead of its
     *  default. May be a tempHid before save; the save flow rewrites it
     *  to the real hid like any other reference. */
    widget: HerpId;
}
