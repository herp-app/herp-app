import type { HerpId, IValues } from "./general.js";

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

/**
 * A slot placement, encoded as a FieldBlock-style discriminated union:
 * exactly one variant key is set and carries that placement's typed
 * payload. Every placement — including ordinary entity-field placements
 * — goes through this shape so the renderer / save / palette / sidebar
 * paths can drop the legacy hid-prefix dispatch and switch on a single
 * variant key. See notes/STANDALONE_LAYOUT_ELEMENTS.md for the design.
 *
 * Per-variant sub-types are intentionally permissive (optional `wrapper`
 * etc.) so new per-placement decoration fields land as plain additions.
 */
export interface IElementFieldVariant {
    fieldReference: HerpId;
    wrapper?: "card" | "plain" | "none";
}

export interface IElementEmbeddedLayoutVariant {
    embeddedReference: HerpId;
    params?: IValues;
}

export interface IElementTextVariant {
    body: string;
    wrapper?: "card" | "plain" | "none";
}

export interface IElementDisplayVariant {
    displayReference: HerpId;
    contentId: string;
    wrapper?: "card" | "plain" | "none";
}

export interface IElementViewVariant {
    viewReference: HerpId;
    filterOverride?: IValues;
}

export interface ILayoutSlotElement {
    field?: IElementFieldVariant;
    embeddedLayout?: IElementEmbeddedLayoutVariant;
    text?: IElementTextVariant;
    display?: IElementDisplayVariant;
    view?: IElementViewVariant;
    // Timeline / heading / spacer / divider land here as their kinds ship.
}

/** Discriminator key of `ILayoutSlotElement`. Use `slotElementVariantKey()` to
 *  read it from a value (returns undefined for the legacy string shape). */
export type LayoutSlotElementVariantKey = keyof ILayoutSlotElement;

/**
 * Slot mapping. `element` accepts both shapes during the cut-over:
 *  - **New (target)**: `ILayoutSlotElement` — one variant key set.
 *  - **Legacy (transitional)**: a bare hid string (or hid-wrapper object).
 *    Readers should normalize via `legacySlotElementToBlock()` so the rest
 *    of the pipeline only sees the Block shape. The transitional union
 *    drops after the auto-promote phase finishes (see STANDALONE_LAYOUT_ELEMENTS.md
 *    § Migration plan).
 *
 * `widget` is the orthogonal per-placement widget override (only meaningful
 * when `element.field` is set).
 */
export interface ILayoutSlotMapping {
    slotId: string;
    element: ILayoutSlotElement | HerpId | IValues;
    widget?: any;
}

/** Inspect a slot-mapping element value and return its variant key. Returns
 *  undefined for the legacy hid-string shape — caller is responsible for
 *  routing legacy values through `legacySlotElementToBlock` first. */
export function slotElementVariantKey(
    element: ILayoutSlotMapping["element"],
): LayoutSlotElementVariantKey | undefined {
    if (!element || typeof element !== "object") return undefined;
    if ((element as ILayoutSlotElement).field) return "field";
    if ((element as ILayoutSlotElement).embeddedLayout) return "embeddedLayout";
    if ((element as ILayoutSlotElement).text) return "text";
    if ((element as ILayoutSlotElement).display) return "display";
    if ((element as ILayoutSlotElement).view) return "view";
    return undefined;
}

/**
 * Migrate a legacy `slot.element` value (string hid or `{ _hid }` wrapper)
 * into the new Block shape. The dispatch follows the historical prefix
 * scheme: `LayoutEmbedded.*` → `embeddedLayout` variant, anything else
 * (`Field__*` and the rest) → `field` variant. Used by both the one-shot
 * yml transformation script and the time-boxed backwards-compat reader
 * layer in the yml loader.
 */
export function legacySlotElementToBlock(
    element: ILayoutSlotMapping["element"],
): ILayoutSlotElement {
    // Already migrated — short-circuit. Pass-through preserves any
    // already-typed extras (wrapper config etc.).
    if (slotElementVariantKey(element)) {
        return element as ILayoutSlotElement;
    }
    let hid: string | undefined;
    if (typeof element === "string") {
        hid = element;
    } else if (element && typeof element === "object" && "_hid" in element) {
        const inner = (element as { _hid: unknown })._hid;
        hid = typeof inner === "string" ? inner : inner != null ? String(inner) : undefined;
    }
    if (!hid) {
        // Unrecognized shape — emit an empty block; the renderer will skip
        // the slot. Caller logs / surfaces this if it cares.
        return {};
    }
    if (hid.startsWith("LayoutEmbedded.")) {
        return { embeddedLayout: { embeddedReference: hid } };
    }
    return { field: { fieldReference: hid } };
}

export interface ILayoutConfiguration {
    layout: ILayout;
    slots: Array<ILayoutSlotMapping>;
}

export type LayoutField = Array<ILayoutConfiguration>;
