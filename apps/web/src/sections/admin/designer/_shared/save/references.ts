import { CONFIG_TYPES } from 'herp-types';

/**
 * @file Resource types saved by DesignerSave, the cross-resource reference graph,
 * the save order and the endpoints the types are saved to. Co-locating these
 * keeps them consistent: the order must cover every type REFERENCES names.
 *
 * Reference paths are tentative for non-trivial shapes (layout slot assignments,
 * entity field arrays) and may still change per save flow.
 * The mechanism — temp-hid allocation + post-save rewriting — is what's stable.
 */

export type ResourceType =
    | 'field'
    | 'form'
    | 'layout'
    | 'display'
    | 'dashboard'
    | 'inputWidget'
    | 'displayWidget'
    | 'entity'
    | 'assetType'
    // Leaf resource types that show up as `refType` targets in the
    // per-variant `slots[].element.<variant>.*Reference` paths. The designer
    // does not create them yet (they are loaded from yml), but the path
    // declarations need a type tag so the rewriter's path walker has one
    // uniform registry. `validateSaveOrder` treats them as leaves.
    | 'layoutEmbedded'
    | 'view'
    | 'menu'
    // Whole-doc workflow configs saved by the workflow designer. Node
    // configs/inputs reference other resources only through {{...}}
    // expressions (plain strings) — no tempHid rewrite paths needed, so
    // REFERENCES has no `workflow` entry.
    | 'workflow';

/**
 * Branded `TempHid` — structurally a `string` at runtime, but tagged so
 * the compiler can distinguish "freshly-allocated tempHid" from arbitrary
 * hid strings. The single allocation point is `newTempHid()`; everywhere
 * else (props, queries, embedded objects) hids stay as `string` and need
 * no brand. Branding only the *creation* point catches the most common
 * confusion: passing a real hid where a fresh tempHid is expected on a
 * `kind: 'create'` op.
 */
export type TempHid = string & { readonly __hidBrand: 'temp' };

/** Allocate a fresh tempHid in a stable namespace. */
export function newTempHid(type: ResourceType): TempHid {
    return `__tmp_${type}_${Math.floor(Math.random() * 1e9).toString(36)}` as TempHid;
}

/** Type guard — true when the string lives in our `__tmp_*` namespace. */
export function isTempHid(hid: string): hid is TempHid {
    return hid.startsWith('__tmp_');
}

export type ChangeOp =
    | { kind: 'create'; tempHid: TempHid; data: unknown }
    | { kind: 'update'; hid: string; data: unknown }
    | { kind: 'delete'; hid: string };

export interface DesignerChange {
    type: ResourceType;
    op: ChangeOp;
}

export interface SaveResult {
    type: ResourceType;
    tempHid?: string;
    hid: string;
}

export interface ReferenceLocation {
    /**
     * Path inside the resource's data. Dot-notation; `[]` enters every array
     * element (or every value of an object record).
     * Examples: `'layoutHid'`, `'slots[].assignedHid'`, `'fields[]'`.
     * Terminal segment may be a HerpId string or an object with `_hid`; both
     * are rewritten.
     */
    path: string;
    refType: ResourceType;
    /**
     * When true, the walker recurses into the value at the terminal segment
     * with `refType`'s OWN reference paths. Lets us declare nested-resource
     * locations once (`fields[]: field, recursive`) instead of enumerating
     * every depth × type combination (`fields[].defaultInputWidget`,
     * `fields[].fields[]`, `fields[].items.defaultInputWidget`, …).
     *
     * The recursion is cycle-safe — a per-walk visited-set guards against
     * embedded objects with mutually-referential `_hid`s.
     */
    recursive?: boolean;
    /**
     * When true, `flattenRefsForWire` collapses an embedded `{ _hid, ... }`
     * value at the terminal to just its `_hid` string before sending to the
     * backend. Used for "child collection" paths where each entry is also a
     * first-class resource with its own POST/PUT — embedding the whole
     * object in the parent's payload creates a duplicate write that the
     * backend rejects (or worse, silently persists the redundant copy).
     *
     * In-memory data structures keep the embedded shape: rendering paths
     * (FieldsLayer, FieldDocumentDefault) iterate `parent.fields[]` and
     * read `field.fieldType` etc. directly. Only the wire payload is flat.
     */
    flatten?: boolean;
}

export const REFERENCES: Partial<Record<ResourceType, ReferenceLocation[]>> = {
    // Layout-bearing widgets (e.g. FieldDocumentDefault) embed a layout
    // configuration under `configuration.layout = { layout, slots[] }`.
    // The layout hid AND every slot's element/widget hid can be tempHids
    // for resources created in this session — rewrite them at save.
    // NOTE: input + display widget reference paths are intentionally kept in
    // sync. Widget-kind classification in `DesignerStore.computeDiff` falls
    // back to `inputWidget` when the loaded shape leaves `widgetType` as a
    // hid string (no nested `.widgetType === 'display'` to inspect), so a
    // display widget can ride through the save loop tagged as input. The
    // wire endpoint (`/fieldWidgets`) is the same for both, but the rewrite
    // walker only follows paths registered for the op's resource type — so
    // any path that ONLY existed under `displayWidget` would leave tempHids
    // un-rewritten on the misclassified payload. Keeping both lists symmetric
    // costs nothing (paths missing on an input widget just don't match) and
    // makes the rewrite resilient to that classification glitch.
    inputWidget: [
        { path: 'configuration.layout.layout', refType: 'layout' },
        // Block-shape slot element — one variant key set per slot. Same
        // path scheme as the top-level form/display layouts (see below).
        { path: 'configuration.layout.slots[].element.field.fieldReference', refType: 'field' },
        { path: 'configuration.layout.slots[].element.embeddedLayout.embeddedReference', refType: 'layoutEmbedded' },
        { path: 'configuration.layout.slots[].element.display.displayReference', refType: 'display' },
        { path: 'configuration.layout.slots[].element.view.viewReference', refType: 'view' },
        { path: 'configuration.layout.slots[].widget', refType: 'inputWidget' },
        { path: 'configuration.variants[].element', refType: 'field' },
        { path: 'configuration.variants[].widget', refType: 'displayWidget' },
        // FieldMultiple per-item widget override (`configuration.itemWidget`).
        // A freshly-picked item widget rides as a tempHid until its create
        // resolves — register it so the rewrite swaps it AND collectRefs orders
        // the item-widget create before this (parent) widget's create. Flatten
        // a loaded populated widget object to its hid at the wire boundary.
        { path: 'configuration.itemWidget', refType: 'inputWidget', flatten: true },
    ],
    displayWidget: [
        { path: 'configuration.layout.layout', refType: 'layout' },
        { path: 'configuration.layout.slots[].element.field.fieldReference', refType: 'field' },
        { path: 'configuration.layout.slots[].element.embeddedLayout.embeddedReference', refType: 'layoutEmbedded' },
        { path: 'configuration.layout.slots[].element.display.displayReference', refType: 'display' },
        { path: 'configuration.layout.slots[].element.view.viewReference', refType: 'view' },
        { path: 'configuration.layout.slots[].widget', refType: 'displayWidget' },
        // Per-variant widget overrides on DisplayBlockContent — `element`
        // is a block-variant field hid, `widget` the override widget hid.
        // Both may be tempHids in flight; both need rewriting at save.
        { path: 'configuration.variants[].element', refType: 'field' },
        { path: 'configuration.variants[].widget', refType: 'displayWidget' },
        // FieldMultiple per-item widget override (`configuration.itemWidget`).
        // See the inputWidget list — same rationale; kept symmetric because a
        // display widget can ride through the save loop tagged as inputWidget.
        { path: 'configuration.itemWidget', refType: 'displayWidget', flatten: true },
    ],
    field: [
        // Embedded widget references travel as full IFieldWidget objects in
        // memory (FieldEdit reads `defaultInputWidget.label` etc. for the
        // chooser button preview), but the API expects a hid string on
        // field POST/PUT. `flatten: true` collapses the embedded object to
        // its `_hid` at the wire boundary.
        { path: 'defaultInputWidget', refType: 'inputWidget', flatten: true },
        { path: 'defaultDisplayWidget', refType: 'displayWidget', flatten: true },
        // FieldDocument / FieldBlock embed sub-fields under `fields` (ISchema,
        // an Object-record of IField). Sub-fields are first-class field
        // resources; the embedded copies carry their own widget refs and
        // (for nested document/multiple) their own sub-field refs. Recursive
        // descent into `fields[]` covers all of those automatically.
        // `flatten`: persisted shape is `{ name: hidString, … }` — embedding
        // the whole sub-field object in the parent would duplicate the doc
        // (the sub-field has its own POST).
        { path: 'fields[]', refType: 'field', recursive: true, flatten: true },
        // FieldMultiple embeds a single nested item field under `items`.
        // Same persistence model — items is its own field doc and may itself
        // be a document/multiple, so recurse with the `field` ruleset.
        { path: 'items', refType: 'field', recursive: true, flatten: true },
    ],
    layout: [{ path: 'slots[].assignedHid', refType: 'field' }],
    form: [
        { path: 'layoutHid', refType: 'layout' },
        // Form-level layouts array: each `layout` is the layout doc's hid.
        { path: 'layouts[].layout', refType: 'layout' },
        // Block-shape slot element: one variant key sets its `*Reference` hid.
        { path: 'layouts[].slots[].element.field.fieldReference', refType: 'field' },
        { path: 'layouts[].slots[].element.embeddedLayout.embeddedReference', refType: 'layoutEmbedded' },
        { path: 'layouts[].slots[].element.display.displayReference', refType: 'display' },
        { path: 'layouts[].slots[].element.view.viewReference', refType: 'view' },
        // Per-placement widget override (`slot.widget`). When the user picks
        // a brand-new widget via the placement chooser, the placement holds
        // the widget's tempHid until save rewrites it.
        { path: 'layouts[].slots[].widget', refType: 'inputWidget' },
        // Read widget of a form placement (`slot.displayWidget`, set through the
        // form designer's "Read widget" chooser) — a display-widget tempHid.
        { path: 'layouts[].slots[].displayWidget', refType: 'displayWidget' },
        // Entity reference (sent as hid string by FormSync).
        { path: 'entity', refType: 'entity' },
    ],
    display: [
        { path: 'layoutHid', refType: 'layout' },
        { path: 'layouts[].layout', refType: 'layout' },
        { path: 'layouts[].slots[].element.field.fieldReference', refType: 'field' },
        { path: 'layouts[].slots[].element.embeddedLayout.embeddedReference', refType: 'layoutEmbedded' },
        { path: 'layouts[].slots[].element.display.displayReference', refType: 'display' },
        { path: 'layouts[].slots[].element.view.viewReference', refType: 'view' },
        { path: 'layouts[].slots[].widget', refType: 'displayWidget' },
        { path: 'layouts[].slots[].displayWidget', refType: 'displayWidget' },
        { path: 'entity', refType: 'entity' },
    ],
    // Dashboards mirror displays minus the entity binding — they host
    // standalone elements only. The `field` slot variant remains in the
    // reference list because the slot-element schema is shared; if an
    // admin hand-mogels a field into a dashboard yml it round-trips
    // through the rewriter (the runtime renderer just drops the slot).
    dashboard: [
        { path: 'layoutHid', refType: 'layout' },
        { path: 'layouts[].layout', refType: 'layout' },
        { path: 'layouts[].slots[].element.field.fieldReference', refType: 'field' },
        { path: 'layouts[].slots[].element.embeddedLayout.embeddedReference', refType: 'layoutEmbedded' },
        { path: 'layouts[].slots[].element.display.displayReference', refType: 'display' },
        { path: 'layouts[].slots[].element.view.viewReference', refType: 'view' },
        { path: 'layouts[].slots[].widget', refType: 'displayWidget' },
    ],
    entity: [{ path: 'fields[]', refType: 'field', recursive: true, flatten: true }],
    // AssetType mirrors the entity's metadata-field map — same `fields[]` shape.
    assetType: [{ path: 'fields[]', refType: 'field', recursive: true, flatten: true }],
    // View resources carry references to the entity they operate on,
    // the fields used by their viewType variant, and the menus they
    // expose as actions. The kanban variant may also reference a
    // Display (`cardDisplay`) and a Form (`editForm`).
    view: [
        // The view's payload may carry the entity / column field / etc.
        // as either a hid string (designer-side state for chooser picks)
        // or a populated `{ _hid, ... }` object (loaded from the API).
        // The persisted yml/db shape is always a hid string, so flatten
        // every cross-resource reference at the wire boundary — sending
        // the embedded shape causes the backend's populate step to walk
        // into the snapshot and re-validate stale nested data (e.g. an
        // embedded `defaultInputWidget` object on a column field, which
        // the Field schema then rejects as "must be a string").
        { path: 'entity', refType: 'entity', flatten: true },
        // Table variant — each column references a Field; per-row
        // actions reference menus.
        { path: 'viewType.table.columns[].field', refType: 'field', flatten: true },
        // Per-column display-widget override. A freshly-picked widget
        // rides as a tempHid until its displayWidget create resolves —
        // register the path so the rewrite walker swaps it for the real
        // hid, and flatten so a loaded populated widget object collapses
        // to its hid at the wire boundary (same reasoning as the column
        // field above).
        { path: 'viewType.table.columns[].widget', refType: 'displayWidget', flatten: true },
        { path: 'viewType.table.rowActions[]', refType: 'menu', flatten: true },
        // Kanban variant — fields the kanban view binds to on the
        // entity, the card display, the edit form, item actions.
        { path: 'viewType.kanban.columns', refType: 'field', flatten: true },
        { path: 'viewType.kanban.weight', refType: 'field', flatten: true },
        { path: 'viewType.kanban.cardDisplay', refType: 'display', flatten: true },
        { path: 'viewType.kanban.editForm', refType: 'form', flatten: true },
        { path: 'viewType.kanban.itemActions[]', refType: 'menu', flatten: true },
        // Card-list variant — the single Display rendered on every card,
        // and optional per-card item actions.
        { path: 'viewType.cardList.display', refType: 'display', flatten: true },
        { path: 'viewType.cardList.itemActions[]', refType: 'menu', flatten: true },
        // List-and-detail variant — the Display every list item is drawn
        // with, the menu that opens the selected record in the pane, and
        // optional per-item actions.
        { path: 'viewType.listDetail.display', refType: 'display', flatten: true },
        { path: 'viewType.listDetail.detailAction', refType: 'menu', flatten: true },
        { path: 'viewType.listDetail.itemActions[]', refType: 'menu', flatten: true },
        // View-level toolbar actions.
        { path: 'actions[]', refType: 'menu', flatten: true },
    ],
};

// Layouts go first because widgets can embed a `configuration.layout.layout`
// hid (FieldDocumentDefault et al.) — the widget's tempHid → real-hid map
// for that layout must be populated before the widget POST runs. Fields then
// follow because they can carry widget refs in their `defaultInputWidget` /
// `defaultDisplayWidget`. Layouts themselves have no outgoing tempHid
// references in their persisted shape (their `root` region is `id`-keyed).
export const SAVE_ORDER: ResourceType[] = [
    'layout',
    'inputWidget',
    'displayWidget',
    'field',
    'entity',
    // AssetType, like entity, carries a `fields[]` map of metadata field refs;
    // placed after `field` so a freshly-created field POSTs before the
    // assetType PUT that references it.
    'assetType',
    // Leaf types referenced from form/display slot variants. No outgoing
    // tempHid refs of their own today; placed before `form`/`display` so
    // `validateSaveOrder` sees them as already-saved when those resolve.
    'layoutEmbedded',
    'menu',
    'view',
    'form',
    'display',
    // Dashboards reference layouts + leaf resources (display / view /
    // layoutEmbedded), no outgoing refs from anything else into them.
    // Placed after `display` so the topo-sort sees its dependencies
    // (layouts, displays, views) saved first.
    'dashboard',
    // Workflows are leaves — nothing references them and their own
    // cross-resource references are expression strings (never tempHids).
    'workflow',
];

type RestPathRow = Extract<(typeof CONFIG_TYPES)[number], { restPath: string }>;

// The restPath of every CONFIG_TYPES row that has one.
const REST_PATHS = Object.fromEntries(
    CONFIG_TYPES
        .filter((row): row is RestPathRow => 'restPath' in row)
        .map((row) => [row.type, row.restPath]),
) as Record<RestPathRow['type'], string>;

/**
 * The REST path of each resource type, read from its CONFIG_TYPES row:
 * DesignerSave POSTs, PUTs and DELETEs there, labels its dryRun log with it and
 * invalidates the queries below it after a commit.
 */
export const ENDPOINTS: Record<ResourceType, string> = {
    field: REST_PATHS.field,
    form: REST_PATHS.form,
    layout: REST_PATHS.layout,
    display: REST_PATHS.display,
    dashboard: REST_PATHS.dashboard,
    menu: REST_PATHS.menu,
    // Both input + display widgets share the `/fieldWidgets` endpoint;
    // discrimination is via the `widgetType` field on the document itself.
    inputWidget: REST_PATHS.fieldWidget,
    displayWidget: REST_PATHS.fieldWidget,
    entity: REST_PATHS.entity,
    assetType: REST_PATHS.assetType,
    layoutEmbedded: REST_PATHS.layoutEmbedded,
    view: REST_PATHS.view,
    workflow: REST_PATHS.workflow,
};

/**
 * Asserts SAVE_ORDER *covers* every type that appears in REFERENCES (each type
 * with refs, and every `refType`, is listed in SAVE_ORDER). Throws on a missing
 * entry — the realistic footgun when adding a new reference type.
 *
 * NOTE: this intentionally does NOT assert a strict topological sort. The
 * reference graph is legitimately cyclic at the type level — forms, displays and
 * views cross-reference each other (a form embeds a display, a view's kanban
 * references a display + form, a display embeds a display), and fields reference
 * their widgets while widgets embed layouts that reference fields. No single
 * linear SAVE_ORDER can be a topological sort of a cyclic graph. Runtime save
 * correctness is handled by tempHid rewriting + per-group dependency sorting
 * (`sortCreatesByDeps`); a fully order-independent two-phase save (create all,
 * then patch refs) is the proper long-term fix and is tracked separately.
 */
export function validateSaveOrder(): void {
    const known = new Set<ResourceType>(SAVE_ORDER);
    for (const [type, refs] of Object.entries(REFERENCES) as [ResourceType, ReferenceLocation[] | undefined][]) {
        if (!refs) continue;
        if (!known.has(type)) {
            throw new Error(`SAVE_ORDER missing type "${type}"`);
        }
        for (const r of refs) {
            if (!known.has(r.refType)) {
                throw new Error(`SAVE_ORDER missing referenced type "${r.refType}"`);
            }
        }
    }
}

// ── HID rewriting ────────────────────────────────────────────────────

type PathSegment = { kind: 'key'; key: string } | { kind: 'each' };

function parsePath(path: string): PathSegment[] {
    const segments: PathSegment[] = [];
    for (const part of path.split('.')) {
        if (part.endsWith('[]')) {
            segments.push({ kind: 'key', key: part.slice(0, -2) });
            segments.push({ kind: 'each' });
        } else {
            segments.push({ kind: 'key', key: part });
        }
    }
    return segments;
}

/** Replace at the terminal segment: swap a tempHid string or `_hid` for its
 *  realHid counterpart. When `recurseAs` is set, the value is *also* walked
 *  with that type's reference rules — covers nested embedded resources. */
function rewriteTerminal(
    value: unknown,
    rewrite: Map<string, string>,
    recurseAs: ResourceType | undefined,
    visited: WeakSet<object>,
): unknown {
    let next: unknown = value;
    if (typeof value === 'string' && rewrite.has(value)) {
        next = rewrite.get(value);
    } else if (
        value !== null
        && typeof value === 'object'
        && '_hid' in value
        && typeof (value as { _hid: unknown })._hid === 'string'
        && rewrite.has((value as { _hid: string })._hid)
    ) {
        next = { ...(value as object), _hid: rewrite.get((value as { _hid: string })._hid) };
    }
    if (recurseAs && next !== null && typeof next === 'object' && !Array.isArray(next)) {
        if (visited.has(next as object)) return next;
        visited.add(next as object);
        next = applyRefs(recurseAs, next, rewrite, visited);
    }
    return next;
}

function walkAndReplace(
    value: unknown,
    segments: PathSegment[],
    rewrite: Map<string, string>,
    recurseAs: ResourceType | undefined,
    visited: WeakSet<object>,
): unknown {
    if (segments.length === 0) {
        return rewriteTerminal(value, rewrite, recurseAs, visited);
    }
    if (value === null || value === undefined) return value;
    const [seg, ...rest] = segments;
    if (seg.kind === 'each') {
        if (Array.isArray(value)) {
            return value.map((item) => walkAndReplace(item, rest, rewrite, recurseAs, visited));
        }
        // Object records (e.g. `entity.fields` keyed by name) need each-style
        // descent too so tempHid values get rewritten to real hids on save.
        if (value && typeof value === 'object') {
            const out: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(value)) {
                out[k] = walkAndReplace(v, rest, rewrite, recurseAs, visited);
            }
            return out;
        }
        return value;
    }
    if (typeof value !== 'object' || Array.isArray(value)) return value;
    const obj = value as Record<string, unknown>;
    if (!(seg.key in obj)) return value;
    return { ...obj, [seg.key]: walkAndReplace(obj[seg.key], rest, rewrite, recurseAs, visited) };
}

function applyRefs(
    type: ResourceType,
    data: unknown,
    rewrite: Map<string, string>,
    visited: WeakSet<object>,
): unknown {
    const refs = REFERENCES[type];
    if (!refs || refs.length === 0) return data;
    let next: unknown = data;
    for (const ref of refs) {
        next = walkAndReplace(
            next,
            parsePath(ref.path),
            rewrite,
            ref.recursive ? ref.refType : undefined,
            visited,
        );
    }
    return next;
}

/**
 * Apply a `tempHid → realHid` map to all reference locations of a given type.
 * Returns a fresh data object; original is not mutated. Recurses into nested
 * resources when a reference is marked `recursive` (cycle-safe via a per-walk
 * visited-set).
 */
export function rewriteRefs(type: ResourceType, data: unknown, rewrite: Map<string, string>): unknown {
    if (rewrite.size === 0) return data;
    return applyRefs(type, data, rewrite, new WeakSet());
}

// ── Wire-payload flattening ──────────────────────────────────────────
//
// In-memory we keep `parent.fields[name]` as a full embedded `IField` object
// because rendering paths (FieldsLayer, FieldDocumentDefault, …) read its
// `fieldType` / `label` / etc. directly. Persisted YAML / Mongo docs use a
// flat hid-string reference, because the sub-field is its own document with
// its own POST. `flattenRefsForWire` runs at the network boundary in
// `sendOp` and replaces embedded objects at flat-marked paths with their
// `_hid` strings, so the wire payload matches the persisted shape.

function flattenAtPath(value: unknown, segments: PathSegment[]): unknown {
    if (segments.length === 0) {
        if (value && typeof value === 'object' && !Array.isArray(value)
            && '_hid' in value
            && typeof (value as { _hid: unknown })._hid === 'string') {
            return String((value as { _hid: string })._hid);
        }
        return value;
    }
    if (value === null || value === undefined) return value;
    const [seg, ...rest] = segments;
    if (seg.kind === 'each') {
        if (Array.isArray(value)) {
            return value.map((item) => flattenAtPath(item, rest));
        }
        if (value && typeof value === 'object') {
            const out: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(value)) {
                out[k] = flattenAtPath(v, rest);
            }
            return out;
        }
        return value;
    }
    if (typeof value !== 'object' || Array.isArray(value)) return value;
    const obj = value as Record<string, unknown>;
    if (!(seg.key in obj)) return value;
    return { ...obj, [seg.key]: flattenAtPath(obj[seg.key], rest) };
}

/**
 * Flatten embedded references at all `flatten: true` paths of `type`. Used
 * at the wire boundary to match the persisted shape — `parent.fields[name]`
 * becomes the sub-field's hid string, not the whole IField object. Returns
 * a fresh data object; original is not mutated.
 */
export function flattenRefsForWire(type: ResourceType, data: unknown): unknown {
    const refs = REFERENCES[type];
    if (!refs) return data;
    let next: unknown = data;
    for (const ref of refs) {
        if (!ref.flatten) continue;
        next = flattenAtPath(next, parsePath(ref.path));
    }
    return next;
}

// ── Reference collection (for intra-group ordering on save) ──────────

function collectTerminal(
    value: unknown,
    out: Set<string>,
    recurseAs: ResourceType | undefined,
    visited: WeakSet<object>,
): void {
    if (typeof value === 'string' && value) {
        out.add(value);
    } else if (value && typeof value === 'object' && '_hid' in value
        && typeof (value as { _hid: unknown })._hid === 'string') {
        out.add(String((value as { _hid: string })._hid));
    }
    if (recurseAs && value !== null && typeof value === 'object' && !Array.isArray(value)) {
        if (visited.has(value as object)) return;
        visited.add(value as object);
        gatherRefs(recurseAs, value, out, visited);
    }
}

function collectAtPath(
    value: unknown,
    segments: PathSegment[],
    out: Set<string>,
    recurseAs: ResourceType | undefined,
    visited: WeakSet<object>,
): void {
    if (segments.length === 0) {
        collectTerminal(value, out, recurseAs, visited);
        return;
    }
    if (value === null || value === undefined) return;
    const [seg, ...rest] = segments;
    if (seg.kind === 'each') {
        if (Array.isArray(value)) {
            for (const item of value) collectAtPath(item, rest, out, recurseAs, visited);
        } else if (value && typeof value === 'object') {
            for (const v of Object.values(value)) collectAtPath(v, rest, out, recurseAs, visited);
        }
        return;
    }
    if (typeof value !== 'object' || Array.isArray(value)) return;
    const obj = value as Record<string, unknown>;
    if (!(seg.key in obj)) return;
    collectAtPath(obj[seg.key], rest, out, recurseAs, visited);
}

function gatherRefs(
    type: ResourceType,
    data: unknown,
    out: Set<string>,
    visited: WeakSet<object>,
): void {
    const refs = REFERENCES[type];
    if (!refs || refs.length === 0) return;
    for (const ref of refs) {
        collectAtPath(
            data,
            parsePath(ref.path),
            out,
            ref.recursive ? ref.refType : undefined,
            visited,
        );
    }
}

/**
 * Gather every hid referenced by `data` at any of the type's reference
 * paths (recursing into nested resources for `recursive` refs). Used by the
 * save loop to topologically order creates within a single resource-group:
 * e.g. a FieldDocument's `field:create` must run **after** its sub-field
 * creates so `rewriteRefs` has the real hids available when it sends the
 * parent's payload.
 */
export function collectRefs(type: ResourceType, data: unknown): Set<string> {
    const out = new Set<string>();
    gatherRefs(type, data, out, new WeakSet());
    return out;
}
