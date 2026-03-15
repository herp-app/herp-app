import { HerpId, IValues } from "./general.js";

// ── Grid ──────────────────────────────────────────────────────────────
export type Layout2GridSpan = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;
export type Layout2GapSize = "none" | "xs" | "sm" | "md" | "lg" | "xl";
export type Layout2LayoutMode = "stack" | "grid";

// ── Region ────────────────────────────────────────────────────────────
export interface ILayout2Region {
    id: string;
    layout: Layout2LayoutMode;
    columns?: Array<{ span: Layout2GridSpan }>;
    gap?: Layout2GapSize;
    elements: Array<ILayout2Element>;
}

// ── Element data (inner content of each block key) ───────────────────

export interface ILayout2SlotData {
    id: string;
    layout?: Layout2LayoutMode;
    columns?: Array<{ span: Layout2GridSpan }>;
    gap?: Layout2GapSize;
}

export interface ILayout2HeadingData {
    id: string;
    props: {
        text: string;
        level: number;
    };
}

export interface ILayout2RegionData extends ILayout2Region {}

export interface ILayout2TabsData {
    id: string;
    props: {
        defaultTab?: string;
        tabs: Array<{
            id: string;
            label: string;
            region: ILayout2Region;
        }>;
    };
}

export interface ILayout2CollapseData {
    id: string;
    props: {
        title: string;
        defaultOpen?: boolean;
        region: ILayout2Region;
    };
}

export interface ILayout2FieldsetData {
    id: string;
    props: {
        label: string;
        region: ILayout2Region;
    };
}

export interface ILayout2FixToTopData {
    id: string;
    props: {
        region: ILayout2Region;
    };
}

// ── Element (FieldBlock format: exactly one key = block type) ────────

export type ILayout2Element =
    | { slot: ILayout2SlotData }
    | { heading: ILayout2HeadingData }
    | { region: ILayout2RegionData }
    | { tabs: ILayout2TabsData }
    | { collapse: ILayout2CollapseData }
    | { fieldset: ILayout2FieldsetData }
    | { fixToTop: ILayout2FixToTopData };

// ── Root document ─────────────────────────────────────────────────────
export interface ILayout2 extends IValues {
    type: "layout2";
    bundle: string;
    name: string;
    label: string;
    template?: boolean;
    root: ILayout2Region;
}

// ── Slot-Mapping (used where a layout2 is consumed) ───────────────────
export interface ILayout2SlotMapping {
    slotId: string;
    element: HerpId | IValues;
    widget?: any;
}

export interface ILayout2Configuration {
    layout: ILayout2;
    for?: HerpId;
    slots: Array<ILayout2SlotMapping>;
}

export type Layout2Field = Array<ILayout2Configuration>;
