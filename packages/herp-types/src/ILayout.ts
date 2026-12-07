import type { HerpId, IValues } from "./general.js";
import type { IFieldWidget, LabelPlacement, WidgetLabelPlacement } from "./IFields.js";

/**
 * @file The layout contracts. A reusable layout is a tree of regions and element blocks (fieldsets,
 * tabs, wrappers, fixToTop and root-only page areas) plus its optional sidebar rail (`sidebarRail`:
 * sections beside the page, each a slot). The place that uses a layout maps its slots to fields or
 * standalone elements, and adds visibility rules. A tab of a tabs element can carry an icon. A tabs
 * element made in code can mount only its open tab. A placement can be a container (a card or tabs placed
 * in a slot): the placements inside it name it as their `parent` (see `utils/layoutContainers`).
 */

// ── Conditional visibility ────────────────────────────────────────────
//
// A condition is an IFilter (JSON-serialized) evaluated against the current
// data context: `true` → show, `false` → hide. Visibility is ALWAYS
// consumer-side (ILayoutConfiguration), never baked into the reusable `ILayout`
// structure — a filter references a specific entity's fields, so it must not
// travel with a shared/template layout.

/** What a condition filter runs against. Default: the placement's own resolved
 *  values (form/content values for the parent doc). */
export type ConditionSource = "content" | "form" | "user";

export interface ILayoutCondition {
    /** JSON-serialized `IFilter`. Stored as a string because the layout config
     *  is entity-agnostic (cannot bind a typed filter schema); the designer's
     *  FilterWidget serializes it and the renderer JSON-parses before
     *  evaluating. Mirrors `IView.defaultFilter`. */
    filter: string;
    source?: ConditionSource;
}

/**
 * A named, reusable visibility rule: one filter that gates many structural
 * nodes. Membership is inverted — the group lists the node `id`s / `slotId`s it
 * controls — so nothing has to be written into the layout structure (which
 * stays reusable). Lives on {@link ILayoutConfiguration.visibilityGroups}.
 */
export interface IVisibilityGroup {
    /** Stable identifier / display name, referenced by the designer. */
    name: string;
    /** JSON-serialized `IFilter` (see {@link ILayoutCondition.filter}). */
    filter: string;
    source?: ConditionSource;
    /** Stable node `id`s (region / fieldset / tabs) and / or `slotId`s this
     *  group hides when the filter is false. */
    members: string[];
}

// ── Grid ──────────────────────────────────────────────────────────────
export type LayoutGridSpan = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;
export type LayoutGapSize = "none" | "xs" | "sm" | "md" | "lg" | "xl";
export type LayoutLayoutMode = "stack" | "grid";
/** Layout of a slot's placements. Slots additionally accept `inline` (a wrapping
 *  row); regions keep {@link LayoutLayoutMode}. */
export type LayoutSlotLayoutMode = LayoutLayoutMode | "inline";
/** Horizontal alignment of a slot's content within the slot. */
export type LayoutAlign = "left" | "center" | "right";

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
    layout?: LayoutSlotLayoutMode;
    columns?: Array<{ span: LayoutGridSpan }>;
    gap?: LayoutGapSize;
    /** Horizontal alignment of the slot's content. Default: left. */
    align?: LayoutAlign;
    /** Label-placement proposal for the fields placed in this slot. A placement's
     *  `labelPlacement` wins; unset falls back to the host default. */
    labelPlacement?: LabelPlacement;
    /** Minimum column width in px. When set on a `grid` slot it beats `columns`:
     *  the grid becomes `repeat(auto-fit, minmax(<px>, 1fr))`. */
    minColumnWidth?: number;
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
        /** Id of the tab that is open first. Without it (or with an unknown id) the first tab opens. */
        defaultTab?: string;
        /**
         * Mount only the open tab, so a closed tab does not keep working (polling, for example).
         * Off by default: then all tabs stay mounted, and fields in a closed tab still count for
         * the form (error badges, for example). Only for layouts made in code. The layout schema
         * has no field for it, so a stored layout never sets it.
         */
        onlyActivePanel?: boolean;
        tabs: Array<{
            id: string;
            label: string;
            /** Icon name (an icon ligature) shown in front of the label. */
            icon?: string;
            region: ILayoutRegion;
        }>;
    };
}

/**
 * @deprecated Merged into {@link ILayoutFieldsetData} — a fieldset with
 * `collapsible: true` and `labelVariant: "subtitle1"` is equivalent. Kept only
 * so existing (un-resaved) layouts still load/render; the designer normalises
 * `collapse` elements to `fieldset` on load and no longer creates them.
 */
export interface ILayoutCollapseData {
    id: string;
    props: {
        title: string;
        defaultOpen?: boolean;
        region: ILayoutRegion;
    };
}

/** Visual wrapper of a fieldset element. */
export type FieldsetVariant = "section" | "bordered" | "card";
/** Typography variant used for the fieldset label. */
export type FieldsetLabelVariant = "h4" | "h5" | "h6" | "subtitle1" | "subtitle2";

export interface ILayoutFieldsetData {
    id: string;
    props: {
        label: string;
        region: ILayoutRegion;
        /** Visual wrapper. Default: "section". */
        variant?: FieldsetVariant;
        /** Typography variant for the label. Default: "h5". */
        labelVariant?: FieldsetLabelVariant;
        /** Show an expand/collapse toggle. Default: true. */
        collapsible?: boolean;
        /** Initial open state when collapsible. Default: true. */
        defaultOpen?: boolean;
        /** Custom toggle icon (name) for the expanded state. Replaces the chevron. */
        iconExpanded?: string;
        /** Custom toggle icon (name) for the collapsed state. */
        iconCollapsed?: string;
        /** Hide the toggle icon (the header label stays clickable). Default: false. */
        hideToggleIcon?: boolean;
        /** Static icon (name) shown before the label. */
        icon?: string;
        /** Static description shown under the label (translated by the renderer). */
        description?: string;
    };
}

export interface ILayoutFixToTopData {
    id: string;
    props: {
        region: ILayoutRegion;
    };
}

/** Visual wrapper of a `wrapper` element — purely for visual grouping (no label
 *  or collapse, unlike a fieldset). */
export type WrapperVariant = "card" | "paper" | "outlined" | "plain" | "strip";

export interface ILayoutWrapperData {
    id: string;
    props: {
        /** Visual container. Default: "card". */
        variant?: WrapperVariant;
        /** The label placement the wrapper proposes to the fields inside it, which they inherit
         *  unless a slot, placement or widget sets its own. `inherit` (and unset) passes the
         *  enclosing proposal on; a `strip` proposes `top` when unset. */
        labelPlacement?: WidgetLabelPlacement;
        region: ILayoutRegion;
    };
}

/** Every page-area kind: the page target a root-level `pageArea` element portals
 *  its region into (`headerMedia` / `headerMeta` = the page header). The right rail is no page
 *  area: it is the layout's own {@link ILayoutSidebarRail}. */
export const PAGE_AREAS = ["headerMedia", "headerMeta"] as const;
export type PageAreaKind = (typeof PAGE_AREAS)[number];

/**
 * A page area: a root-level block whose single region renders at a page target
 * (header media, header meta line) when the host provides one, and inline
 * in place otherwise (phone, record modal, embedded display, kanban card). At
 * most one per `area`, and only directly in the layout root (see
 * `pageAreaViolations` in `herp-types/utils`). Its region holds any elements.
 */
export interface ILayoutPageAreaData {
    id: string;
    props: {
        area: PageAreaKind;
        /** Optional label of the target. */
        label?: string;
        /** Optional icon (name) of the target. */
        icon?: string;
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
    | { wrapper: ILayoutWrapperData }
    | { fixToTop: ILayoutFixToTopData }
    | { pageArea: ILayoutPageAreaData };

// ── Sidebar rail ──────────────────────────────────────────────────────

/**
 * One section of a layout's sidebar rail: an accordion entry with a label and an icon. The section
 * is a slot: its `id` is the slot id the place that uses the layout maps placements to (a timeline,
 * an embedded app widget, fields, any other slot element), stacked. Its id is unique among the
 * sections and the slots of the layout tree (see `sidebarRailViolations` in `herp-types/utils`).
 */
export interface ILayoutSidebarRailSection {
    /** Stable id of the section and id of its slot. */
    id: string;
    /** Title of the section (translated by the renderer). */
    label: string;
    /** Icon (name) before the title and on the collapsed strip. */
    icon?: string;
}

/**
 * The sidebar rail of a layout: the column right of the page (beside the page header, the full
 * height of the tab) with its sections as an accordion and the record's created / updated lines as
 * a fixed footer. It is rendered only where the layout is the main layout of a tab, never where the
 * layout is embedded or referenced. A disabled rail keeps its sections (and the placements mapped
 * to them), it is only not rendered.
 */
export interface ILayoutSidebarRail {
    /** Whether the rail is rendered. */
    enabled?: boolean;
    /** The sections, in order. */
    sections?: Array<ILayoutSidebarRailSection>;
}

/** Slot id (and section id) of the activity section every new rail starts with. */
export const SIDEBAR_RAIL_TIMELINE_SLOT = "timeline";

/** The rail a layout gets when the rail is switched on for the first time: one "Activity" section
 *  for the record's timeline, so every page starts with the same rail. */
export function defaultSidebarRail(enabled = true): ILayoutSidebarRail {
    return { enabled, sections: [{ id: SIDEBAR_RAIL_TIMELINE_SLOT, label: "Activity", icon: "history" }] };
}

// ── Root document ─────────────────────────────────────────────────────
export interface ILayout extends IValues {
    type: "layout";
    bundle: string;
    name: string;
    label: string;
    template?: boolean;
    root: ILayoutRegion;
    /** The layout's sidebar rail (see {@link ILayoutSidebarRail}); unset = no rail. */
    sidebarRail?: ILayoutSidebarRail;
}

// ── Slot-Mapping (used where a layout is consumed) ───────────────────

/**
 * A slot placement, encoded as a FieldBlock-style discriminated union:
 * exactly one variant key is set and carries that placement's typed
 * payload. Every placement goes through this shape, ordinary entity-field
 * placements too. So the renderer, save, palette and sidebar paths switch
 * on one variant key and not on a hid prefix.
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

/**
 * An embedded-layout configuration document: loads an external resource
 * (an app endpoint or a custom URL) into an iframe. This is the
 * shared base shape; the API refines `embeddedType` with concrete
 * reference/app types on top of this (see the API's LayoutEmbedded).
 */
export interface ILayoutEmbedded extends IValues {
    type?: HerpId;
    bundle: string;
    name: string;
    label: string;
    description?: string;
    embeddedType?: {
        app?: {
            /** Populated App reference (or its hid). */
            app?: { _hid?: string; name?: string;[key: string]: unknown };
            endpoint?: string;
        };
        custom?: {
            url?: string;
        };
    };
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
    /** Always-appended base filter for this placed view. JSON-serialized
     *  IFilter whose values may contain herp-expressions resolved against the
     *  surrounding context (e.g. `{{context(contentId:/contentId)}}`). ANDed
     *  with the user's live filter at fetch time and not user-clearable. */
    defaultFilter?: string;
}

export interface IElementTimelineVariant {
    timelineReference: HerpId;
}

export interface IElementBadgeVariant {
    /** Literal or herp-expression, resolved at render via the data context. */
    text: string;
    /**
     * Freely chosen color from the color-input widget — a hex (`#rrggbb`) or a
     * MUI palette preset key (e.g. `primary`, `red`). Resolved to a concrete hex
     * at render. Unset → default chip styling.
     */
    color?: string;
    /** Icon name from the existing icon-name set. */
    icon?: string;
    wrapper?: "card" | "plain" | "none";
}

/** Severities for a `message` element; each carries a default icon + color. */
export type MessageSeverity = "error" | "warning" | "success" | "info";

export interface IElementMessageVariant {
    severity: MessageSeverity;
    /** Literal or herp-expression. */
    title?: string;
    /** Literal or herp-expression. */
    body: string;
    /** Severity carries a default icon; this overrides it. */
    icon?: string;
    wrapper?: "card" | "plain" | "none";
}

/**
 * Version history of the record currently rendered (the display's own record —
 * resolved from the data context, not a reference). Entity-agnostic: works on
 * any content type. For records that carry a `blob` handle (assets), each
 * version row additionally offers a download of that version's file bytes.
 */
export interface IElementVersionsVariant {
    /** Optional section heading (literal or herp-expression). */
    title?: string;
}

/**
 * "Used in" list of the record currently rendered: every content record that
 * references it (generic usage lookup, GET /usages/:hid). Entity-agnostic.
 */
export interface IElementUsagesVariant {
    /** Optional section heading (literal or herp-expression). */
    title?: string;
}

/**
 * The workflows a person can start for the record currently rendered: every menu trigger whose
 * entity gate names the record's entity and that the person may execute
 * (`GET /api/workflows/menu-triggers`), as buttons, grouped and ordered by the triggers' own `group`
 * and `weight`. The record comes from the data context, not from a reference, so the element works
 * on any entity. `style`, `group` and `exclude` choose the look and which triggers show (designer,
 * 2026-11-25).
 */
export interface IElementWorkflowActionsVariant {
    /** Optional heading above the list (literal or herp-expression), as on `versions` and `usages`. */
    title?: string;
    /** `button` (default): outlined buttons; `link`: text links, e.g. inside a card of the page. */
    style?: "button" | "link";
    /** Only the triggers of this group (the group set on the trigger node); unset = every group. */
    group?: string;
    /** Workflows (hids) whose triggers this element leaves out, e.g. one that has its own place. */
    exclude?: string[];
}

/**
 * A card placed in a slot: a container placement. Its settings are those of the layout's fieldset
 * element; its content are the placements that name it as their `parent` (inner slot `content`).
 */
export interface IElementFieldsetVariant {
    label: string;
    /** Static icon (name) shown before the label. */
    icon?: string;
    /** Static description shown under the label (translated by the renderer). */
    description?: string;
    /** Visual wrapper. Default: "section". */
    variant?: FieldsetVariant;
    /** Show an expand/collapse toggle. Default: true. */
    collapsible?: boolean;
    /** Initial open state when collapsible. Default: true. */
    defaultOpen?: boolean;
}

/** A tab of a placed tabs container: its `id` names its inner slot. */
export interface IElementTabsTab {
    id: string;
    label: string;
    /** Icon name (an icon ligature) shown in front of the label. */
    icon?: string;
}

/**
 * Tabs placed in a slot: a container placement with one inner slot per tab (the tab's `id`); its
 * content are the placements that name it and a tab as their `parent`. With a `label` the tabs sit in
 * a frame with the settings of a placed card (label, icon, description, look, collapsing).
 */
export interface IElementTabsVariant {
    tabs: IElementTabsTab[];
    /** Id of the tab that is open first. Without it (or with an unknown id) the first tab opens. */
    defaultTab?: string;
    /** Heading of the frame around the tabs; without it the tabs have no frame. */
    label?: string;
    icon?: string;
    description?: string;
    variant?: FieldsetVariant;
    collapsible?: boolean;
    defaultOpen?: boolean;
}

export interface ILayoutSlotElement {
    field?: IElementFieldVariant;
    embeddedLayout?: IElementEmbeddedLayoutVariant;
    text?: IElementTextVariant;
    display?: IElementDisplayVariant;
    view?: IElementViewVariant;
    timeline?: IElementTimelineVariant;
    badge?: IElementBadgeVariant;
    message?: IElementMessageVariant;
    versions?: IElementVersionsVariant;
    usages?: IElementUsagesVariant;
    workflowActions?: IElementWorkflowActionsVariant;
    /** A container: the placements naming it as `parent` render inside it. */
    fieldset?: IElementFieldsetVariant;
    /** A container: tabs, the placements naming it and one of its tabs as `parent` render in that tab. */
    tabs?: IElementTabsVariant;
    // Heading / spacer / divider land here as their kinds ship.
}

/** Discriminator key of `ILayoutSlotElement`. Use `slotElementVariantKey()` to
 *  read it from a value (returns undefined for the legacy string shape). */
export type LayoutSlotElementVariantKey = keyof ILayoutSlotElement;

/**
 * Slot mapping. `element` is the Block-shape discriminated union — exactly
 * one variant key set (`field` / `embeddedLayout` / `text` / `display` /
 * `view`). The old hid-string and `{ _hid }` shapes are no longer supported.
 * All ymls use the Block shape now.
 *
 * Note: each variant's `*Reference` field can still arrive as a populated
 * object (`{ _hid, label, ... }`) when the API populates references to
 * depth 1 — that's normal runtime behaviour, not legacy. Readers should
 * coerce via `getHid()` / equivalent at the point of use.
 *
 * `widget` is the orthogonal per-placement widget override (only meaningful
 * when `element.field` is set).
 */
/**
 * The optional per-placement keys (`widget`, `displayWidget`, `labelPlacement`,
 * `condition`) are sent as `null` by the designers when unset, never omitted: the API's update
 * mode keeps a previous value for an omitted key and pairs array entries by index, so an omitted
 * key would let a moved or reordered placement inherit the widget of whatever sat at its index
 * before. `null` resets.
 */
/** The container a placement sits in: the container placement's `_hid` and one of its inner slots. */
export interface ILayoutPlacementParent {
    placement: string;
    slot: string;
}

export interface ILayoutSlotMapping {
    /**
     * Stable id of the placement (`Item.<24 hex>`). The API gives one to a placement saved without
     * it and pairs an update with the previous state by it, a delivery tells the placements of
     * several parties apart by it. The designers keep it from load to save; a hand-written yml may
     * leave it out.
     */
    _hid?: string;
    slotId: string;
    element: ILayoutSlotElement;
    /** Per-placement widget override: a FieldWidget hid, or the populated widget
     *  document when the API populates references. */
    widget?: HerpId | IFieldWidget | null;
    /** Read widget of this placement: display hosts render `displayWidget ?? widget`,
     *  form hosts ignore it. Same shapes as `widget`. */
    displayWidget?: HerpId | IFieldWidget | null;
    /** Per-placement label-placement proposal — wins over the slot and the host
     *  `defaultLabelPlacement` (a widget instance or type setting still wins). */
    labelPlacement?: LabelPlacement | null;
    /** Per-placement one-off visibility gate. Hides this placement when the
     *  filter is false. Lives on the mapping (already consumer-side), so a
     *  single placement can be gated without a named group — and one of several
     *  placements sharing a `slotId` can be gated individually. For shared /
     *  structural visibility use {@link ILayoutConfiguration.visibilityGroups}. */
    condition?: ILayoutCondition | null;
    /** The container placement this placement sits in (`utils/layoutContainers`). The placement
     *  then renders in the container's inner slot; `slotId` keeps the container's outer slot. */
    parent?: ILayoutPlacementParent | null;
}

/** Inspect a slot-mapping element value and return its variant key. Returns
 *  undefined for an empty / unrecognised shape. */
export function slotElementVariantKey(
    element: ILayoutSlotMapping["element"] | undefined,
): LayoutSlotElementVariantKey | undefined {
    if (!element || typeof element !== "object") return undefined;
    if (element.field) return "field";
    if (element.embeddedLayout) return "embeddedLayout";
    if (element.text) return "text";
    if (element.display) return "display";
    if (element.view) return "view";
    if (element.timeline) return "timeline";
    if (element.badge) return "badge";
    if (element.message) return "message";
    if (element.versions) return "versions";
    if (element.usages) return "usages";
    if (element.workflowActions) return "workflowActions";
    if (element.fieldset) return "fieldset";
    if (element.tabs) return "tabs";
    return undefined;
}

export interface ILayoutConfiguration {
    layout: ILayout;
    slots: Array<ILayoutSlotMapping>;
    /** Structural / shared conditional visibility. Each group carries one
     *  filter and the node `id`s / `slotId`s it gates — all consumer-side, so
     *  the reusable `layout` structure stays untouched. */
    visibilityGroups?: Array<IVisibilityGroup>;
}

export type LayoutField = Array<ILayoutConfiguration>;
