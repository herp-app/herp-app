import type { ChangeOp, DesignerChange } from '../save/references';
import type { IField, IFieldWidget, ISchema } from 'herp-types';
import {
    createContext,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ReactNode,
} from 'react';
import { isEqual } from 'lodash';
import { rewriteRefs } from '../save/references';
import { detectFieldMigrations } from '../save/fieldMigration/detectFieldMigrations';
import type { DraftFieldMigration } from '../save/fieldMigration/types';
import useConfiguration from '../../../../../utils/useConfiguration';

/**
 * @file Designer Store (per-designer scope).
 *
 * Single source of truth for the designer's working field & widget data.
 * It keeps a normalized, flat hid-keyed map, not an embedded shape inside
 * the parent plus a parallel change-set. The change-set is DERIVED from the
 * diff between the current store and a baseline snapshot taken at load time.
 *
 * Semantics:
 *
 *   1. `setField(field)`:
 *        - Recursively extracts every embedded sub-field / widget into the
 *          flat map (`fields[hid] = subField`, `widgets[hid] = subWidget`).
 *        - Replaces embedded refs in the input with their hid strings, so
 *          stored entries carry only references downward.
 *        - If `field.name` differs from the previously stored version,
 *          ROTATES the schema-key in every parent that references this
 *          field's hid: `parent.fields[oldName] = hid` → `parent.fields[newName] = hid`.
 *          That's the re-keying job — store-immanent, not a useEffect.
 *
 *   2. `setWidget(widget)`: same shape, no recursion (widgets have no nested
 *      field refs in our schema).
 *
 *   3. `deleteField(hid) / deleteWidget(hid)`: marks the resource as deleted
 *      so the diff produces a `kind: 'delete'` op. Also strips the entry
 *      from any parent that references it.
 *
 *   4. `useField(hid) / useWidget(hid)`: hot-path read; subscribes only to
 *      that specific entry.
 *
 *   5. `getDiff()`: computes the save-plan as `DesignerChange[]` from
 *      baseline vs current. Tempo-ordered by callers (DesignerSave's
 *      existing `sortCreatesByDeps`).
 *
 *   6. Baseline: `setBaseline(fields, widgets)` snapshots the loaded state.
 *      Until then the diff treats EVERY entry as a create.
 *
 * Backward-compat exports: `FieldResolverProvider` (old name), `useFieldFromResolver`
 * and `useWidgetFromResolver` still work — they alias the new hooks so the
 * gradual migration doesn't touch every call site at once.
 */

/**
 * Discriminates input vs display widgets. Carried alongside the widget map
 * because the wire-loaded shape often has `widget.widgetType` as a bare hid
 * string — no `.widgetType === 'display'` to inspect — so `computeDiff`
 * can't reliably guess from data alone. Callers that know the kind (the
 * chooser push path, BlockVariantsSection, etc.) tag entries explicitly via
 * `setWidget(widget, kind)`; baseline loads fall back to a shape-based
 * heuristic, and subsequent pushes correct the tag if it was wrong.
 */
export type WidgetKind = 'input' | 'display';

interface DesignerStoreState {
    fields: Record<string, IField>;
    widgets: Record<string, IFieldWidget>;
    widgetKinds: Record<string, WidgetKind>;
    baselineFields: Record<string, IField>;
    baselineWidgets: Record<string, IFieldWidget>;
    deletedFieldHids: Set<string>;
    deletedWidgetHids: Set<string>;
}

const emptyState: DesignerStoreState = {
    fields: {},
    widgets: {},
    widgetKinds: {},
    baselineFields: {},
    baselineWidgets: {},
    deletedFieldHids: new Set(),
    deletedWidgetHids: new Set(),
};

export interface DesignerStoreApi {
    /** Set a field, normalizing embedded sub-references into the flat store
     *  and rotating any parent's `fields[oldName]` key to `fields[newName]`
     *  when the field's `name` has changed since the previous setField. */
    setField(field: IField): void;
    /** Set a widget (flat — no recursion needed). `kind` tags the entry as
     *  input or display; omit only when the caller genuinely doesn't know
     *  (legacy fallback paths). When provided it overrides whatever the
     *  shape-based heuristic in `computeDiff` would have guessed. */
    setWidget(widget: IFieldWidget, kind?: WidgetKind): void;
    /** Mark a field as deleted; also strips it from any parent that
     *  referenced it via `fields[key]`. */
    deleteField(hid: string): void;
    /** Mark a widget as deleted. */
    deleteWidget(hid: string): void;
    /** Replace the baseline with a fresh snapshot (typically at load).
     *  Anything in current that doesn't appear in baseline becomes a CREATE;
     *  anything in baseline that doesn't appear in current becomes a DELETE;
     *  matching entries with differing data become an UPDATE. */
    setBaseline(fields: IField[], widgets: IFieldWidget[]): void;
    /** Roll baseline forward after a successful save. Pass the `tempToReal`
     *  map built during save so the store rotates every freshly-allocated
     *  tempHid to its persisted realHid — both as map keys AND inside any
     *  embedded references (`field.defaultInputWidget`, parent `fields[]`,
     *  widget `configuration.variants[].widget`, …). Without this rotation
     *  the store keeps tempHid keys, the next API refetch's `setBaseline`
     *  splits current/baseline at those hids, and a phantom `field:update`
     *  / `widget:update` op shows up in the very next `getDiff()`. */
    commitBaseline(tempToReal?: Map<string, string>): void;
    /** Compute the save-plan from baseline vs current. */
    getDiff(): DesignerChange[];
    /** Detect the field data-migrations (rename/type/default/remove) implied by baseline-vs-current,
     *  with their strategy unset — driven at save time. Creates (no baseline) produce none. */
    getMigrationDrafts(ctx: { entity: string }): DraftFieldMigration[];
    /** Synchronous snapshot of the CURRENT flat maps (not the baseline).
     *  Serialization seam for embedded designer sessions (e.g. the workflow
     *  Ask-user-input inline form) that persist the whole session state into
     *  a config blob instead of REST resources. */
    getState(): { fields: Record<string, IField>; widgets: Record<string, IFieldWidget> };
}

const StateContext = createContext<DesignerStoreState>(emptyState);
const ApiContext = createContext<DesignerStoreApi | null>(null);

export function DesignerStoreProvider({ children }: { children: ReactNode }) {
    const [state, setState] = useState<DesignerStoreState>(emptyState);

    // Keep a live ref to the latest state for synchronous reads (e.g.
    // `getDiff()`). The api object below is intentionally STABLE across
    // state changes — recomputing it would cascade through every consumer
    // that has the api in a useEffect-dep array (e.g. FormDesignerLoader's
    // setBaseline effect), creating an infinite re-render loop.
    const stateRef = useRef(state);
    stateRef.current = state;

    const api = useMemo<DesignerStoreApi>(() => ({
        setField(field) {
            setState((prev) => applySetField(prev, field));
        },
        setWidget(widget, kind) {
            setState((prev) => applySetWidget(prev, widget, kind));
        },
        deleteField(hid) {
            setState((prev) => applyDeleteField(prev, hid));
        },
        deleteWidget(hid) {
            setState((prev) => applyDeleteWidget(prev, hid));
        },
        setBaseline(fields, widgets) {
            setState((prev) => applySetBaseline(prev, fields, widgets));
        },
        commitBaseline(tempToReal) {
            setState((prev) => applyCommitBaseline(prev, tempToReal));
        },
        getDiff() {
            return computeDiff(stateRef.current);
        },
        getMigrationDrafts(ctx) {
            const state = stateRef.current;
            const drafts: DraftFieldMigration[] = [];
            for (const [hid, current] of Object.entries(state.fields)) {
                const baseline = state.baselineFields[hid];
                // No baseline means the field is being created. Worth asking about after all: a
                // required one leaves every existing record without a value it is supposed to have.
                if (!baseline) {
                    drafts.push(...detectFieldMigrations(undefined, current, { entity: ctx.entity, fieldHid: hid }));
                } else if (!isEqual(current, baseline)) {
                    drafts.push(...detectFieldMigrations(baseline, current, { entity: ctx.entity, fieldHid: hid }));
                }
            }
            for (const hid of state.deletedFieldHids) {
                if (state.baselineFields[hid]) {
                    drafts.push(...detectFieldMigrations(state.baselineFields[hid], null, { entity: ctx.entity, fieldHid: hid }));
                }
            }
            return drafts;
        },
        getState() {
            return {
                fields: stateRef.current.fields,
                widgets: stateRef.current.widgets,
            };
        },
    }), []);

    return (
        <StateContext.Provider value={state}>
            <ApiContext.Provider value={api}>{children}</ApiContext.Provider>
        </StateContext.Provider>
    );
}

// ── Hooks ────────────────────────────────────────────────────────────

/** Get the store's full API (write methods + diff). */
export function useDesignerStore(): DesignerStoreApi | null {
    return useContext(ApiContext);
}

/** Subscribe to a single field by hid. Re-renders only when that entry
 *  changes. Returns undefined if the hid isn't in the store yet. */
export function useField(hid: string | undefined): IField | undefined {
    const state = useContext(StateContext);
    if (!hid) return undefined;
    return state.fields[hid];
}

/** Subscribe to a single widget by hid. */
export function useWidget(hid: string | undefined): IFieldWidget | undefined {
    const state = useContext(StateContext);
    if (!hid) return undefined;
    return state.widgets[hid];
}

/** Read-only access to the full fields/widgets maps. Use sparingly — most
 *  consumers want `useField(hid)` to scope re-renders. */
export function useStoreSnapshot(): DesignerStoreState {
    return useContext(StateContext);
}

/** Lazy fetch for hids that aren't in the store yet AND aren't a tempHid.
 *  Triggers `/fields/<hid>` and registers the response. */
export function useFieldLazy(hid: string | undefined): IField | undefined {
    const state = useContext(StateContext);
    const api = useContext(ApiContext);
    const fromStore = hid ? state.fields[hid] : undefined;
    const shouldFetch = !!hid && !fromStore && !hid.startsWith('__tmp_') && !hid.startsWith('__sim_');
    const { data } = useConfiguration<IField>(shouldFetch ? `/fields/${hid}` : undefined);
    useEffect(() => {
        if (data && api) api.setField(data);
    }, [data, api]);
    return fromStore ?? data ?? undefined;
}

// ── Hydration (flat store → embedded shape for runtime renderers) ────

/**
 * Rebuild the embedded shape of a field from the flat store. Runtime
 * renderers (FieldsLayer, FieldBlockDefault, FieldMultipleDefault, …) read
 * `.fields[key]` and `.items` as embedded IField objects; the store keeps
 * them as hid strings, so this function walks the field and re-embeds
 * every reference. Cycles short-circuit via a `visited` set.
 *
 * `fallback` carries the embedded shape passed by the caller (typically
 * the loaded form's original IField). It's consulted whenever the store
 * doesn't yet have a sub-field for a referenced hid — e.g., during the
 * first render before `setBaseline` has run, or when the initial fetch
 * carried subs that normalizeForResolver didn't collect (e.g., the API
 * returned only hid-string references at a deeper level). Without this
 * fallback, the inner FieldsLayer would receive raw hid strings in
 * `field.fields[key]` and fail to render anything.
 *
 * Always returns a fresh object — never mutates the input.
 */
export function hydrateField(
    field: IField,
    snapshot: DesignerStoreState,
    fallback?: IField,
    visited: Set<string> = new Set(),
): IField {
    const hid = String(field._hid ?? '');
    if (hid && visited.has(hid)) return field;
    const nextVisited = hid ? new Set(visited).add(hid) : visited;

    let out: IField = field;

    // Hydrate `.fields[key]` (Document/Block/Entity)
    const fields = (out as IField & { fields?: Record<string, string | IField> }).fields;
    const fallbackFields = (fallback as IField & { fields?: Record<string, string | IField> } | undefined)?.fields;
    if (fields && typeof fields === 'object') {
        let touched = false;
        const next: Record<string, IField | string> = {};
        for (const [k, v] of Object.entries(fields)) {
            if (typeof v === 'string') {
                const child = snapshot.fields[v];
                if (child) {
                    const fbChild = fallbackFields && typeof fallbackFields[k] === 'object'
                        ? fallbackFields[k] as IField
                        : undefined;
                    next[k] = hydrateField(child, snapshot, fbChild, nextVisited);
                    touched = true;
                } else if (fallbackFields && isEmbeddedField(fallbackFields[k])) {
                    // Store doesn't have this sub yet — fall back to the
                    // loaded embedded sub so renderers get an IField (not a
                    // hid-string). The sub's own `useResolvedField` will
                    // pick up any later updates.
                    next[k] = hydrateField(fallbackFields[k] as IField, snapshot, undefined, nextVisited);
                    touched = true;
                } else {
                    next[k] = v;
                }
            } else {
                const fbChild = fallbackFields && typeof fallbackFields[k] === 'object'
                    ? fallbackFields[k] as IField
                    : undefined;
                next[k] = isEmbeddedField(v) ? hydrateField(v as IField, snapshot, fbChild, nextVisited) : v;
            }
        }
        if (touched) out = { ...out, fields: next as unknown as ISchema };
    }

    // Hydrate `.items` (Multiple)
    const items = (out as IField & { items?: IField | string }).items;
    const fallbackItems = (fallback as IField & { items?: IField | string } | undefined)?.items;
    const fbItemsField = fallbackItems && isEmbeddedField(fallbackItems) ? fallbackItems as IField : undefined;
    if (typeof items === 'string') {
        const child = snapshot.fields[items];
        if (child) {
            out = { ...out, items: hydrateField(child, snapshot, fbItemsField, nextVisited) } as IField;
        } else if (fbItemsField) {
            out = { ...out, items: hydrateField(fbItemsField, snapshot, undefined, nextVisited) } as IField;
        }
    } else if (isEmbeddedField(items)) {
        out = { ...out, items: hydrateField(items as IField, snapshot, fbItemsField, nextVisited) } as IField;
    }

    // Hydrate widgets (defaultInputWidget / defaultDisplayWidget)
    const diw = (out as IField & { defaultInputWidget?: IFieldWidget | string }).defaultInputWidget;
    if (typeof diw === 'string') {
        const w = snapshot.widgets[diw];
        if (w) out = { ...out, defaultInputWidget: w };
    }
    const ddw = (out as IField & { defaultDisplayWidget?: IFieldWidget | string }).defaultDisplayWidget;
    if (typeof ddw === 'string') {
        const w = snapshot.widgets[ddw];
        if (w) out = { ...out, defaultDisplayWidget: w };
    }

    return out;
}

// ── Backward-compat aliases (used during migration) ──────────────────

export const FieldResolverProvider = DesignerStoreProvider;
export const useFieldFromResolver = useField;
export const useWidgetFromResolver = useWidget;
export const useFieldResolver = useDesignerStore;
export const useFieldFromResolverLazy = useFieldLazy;

// ── Internal: state transitions ─────────────────────────────────────

function applySetField(prev: DesignerStoreState, field: IField): DesignerStoreState {
    const fields = { ...prev.fields };
    const widgets = { ...prev.widgets };
    // Shallow normalize: collapse the field's own embedded refs (widgets,
    // child-field map, items) into hid-strings, but do NOT recurse and
    // overwrite child entries in the store. Children are owned by their
    // own `setField` calls — overwriting them here would let an unrelated
    // parent edit (rename, widget pick) yank a recently-edited child back
    // to whatever stale snapshot the parent happens to carry.
    const normalized = normalizeFieldShallow(field, fields, widgets);

    // Re-key every parent's `.fields[*] === childHid` entry so the key
    // tracks the field's current `name`. We match by HID-VALUE (not by
    // an "oldName" lookup) because a saved form's keys may not literally
    // equal `sub.name`, and the rotation must still kick in on rename.
    // Only re-key parents on an ACTUAL rename. A widget/settings edit leaves
    // the name unchanged and must not touch parent `fields` keys — otherwise an
    // aliased key (key ≠ field.name, valid in yml for both block variants and
    // document fields) gets rewritten to the name, leaving the hid under two
    // keys. `prevName === undefined` means a brand-new store entry: nothing to
    // rename yet.
    const newName = normalized.name;
    const prevName = prev.fields[String(field._hid)]?.name;
    let rotated = false;
    if (newName && prevName !== undefined && newName !== prevName) {
        rotated = rotateParentKeysToName(fields, String(field._hid), newName);
    }

    // Idempotency: if the normalised field deep-equals the previous entry
    // AND no parent's `.fields` map was touched (re-keying) AND the
    // accumulators didn't pick up any new sub-resources, the store is
    // unchanged — return `prev` to avoid useless re-renders downstream.
    const previous = prev.fields[String(field._hid)];
    const sameTopLevel = previous && isEqual(previous, normalized);
    const sameSubFields = Object.keys(fields).every((k) => fields[k] === prev.fields[k])
        && Object.keys(prev.fields).every((k) => k in fields);
    const sameSubWidgets = Object.keys(widgets).every((k) => widgets[k] === prev.widgets[k])
        && Object.keys(prev.widgets).every((k) => k in widgets);
    if (sameTopLevel && sameSubFields && sameSubWidgets && !rotated) return prev;

    fields[String(field._hid)] = normalized;
    return { ...prev, fields, widgets };
}

function applySetBaseline(
    prev: DesignerStoreState,
    fields: IField[],
    widgets: IFieldWidget[],
): DesignerStoreState {
    const baselineFields: Record<string, IField> = {};
    const baselineWidgets: Record<string, IFieldWidget> = {};
    const currentFields = { ...prev.fields };
    const currentWidgets = { ...prev.widgets };
    for (const f of fields) {
        const normalized = normalizeFieldRecursive(f, currentFields, currentWidgets);
        baselineFields[String(f._hid)] = normalized;
        if (!(String(f._hid) in currentFields)) {
            currentFields[String(f._hid)] = normalized;
        }
    }
    for (const w of widgets) {
        baselineWidgets[String(w._hid)] = w;
        if (!(String(w._hid) in currentWidgets)) {
            currentWidgets[String(w._hid)] = w;
        }
    }

    // Idempotency: when the loader's effect re-runs with the same data,
    // the resulting baseline equals the existing one. Return `prev` so the
    // store snapshot ref stays stable and consumers don't churn.
    if (mapsShallowEqual(prev.baselineFields, baselineFields)
        && mapsShallowEqual(prev.baselineWidgets, baselineWidgets)
        && mapsShallowEqual(prev.fields, currentFields)
        && mapsShallowEqual(prev.widgets, currentWidgets)) {
        return prev;
    }
    return {
        ...prev,
        fields: currentFields,
        widgets: currentWidgets,
        baselineFields,
        baselineWidgets,
    };
}

/**
 * Roll baseline forward after a successful save. When `tempToReal` is empty
 * or undefined, this is the classic baseline := current swap (same shape
 * the store had before this fix). When it carries entries, every freshly-
 * allocated tempHid is rotated to its persisted realHid: the map keys move
 * (`fields[tempHid]` → `fields[realHid]`), the entry's own `_hid` is
 * rewritten, and `rewriteRefs` walks the data so embedded references
 * (`field.defaultInputWidget`, parent `fields[]`, widget
 * `configuration.variants[].widget`, …) end up pointing at the realHid too.
 *
 * Without this rotation the store keeps tempHid keys + refs forever; the
 * very next API refetch's `setBaseline` splits current/baseline at those
 * hids and `getDiff()` surfaces a phantom update op the user didn't make.
 */
function applyCommitBaseline(
    prev: DesignerStoreState,
    tempToReal?: Map<string, string>,
): DesignerStoreState {
    const hasRotation = !!tempToReal && tempToReal.size > 0;
    const noChange = prev.baselineFields === prev.fields
        && prev.baselineWidgets === prev.widgets
        && prev.deletedFieldHids.size === 0
        && prev.deletedWidgetHids.size === 0
        && !hasRotation;
    if (noChange) return prev;

    if (!hasRotation) {
        return {
            ...prev,
            baselineFields: prev.fields,
            baselineWidgets: prev.widgets,
            deletedFieldHids: new Set(),
            deletedWidgetHids: new Set(),
        };
    }

    const map = tempToReal as Map<string, string>;
    // Rotate `fields`: move keys, rewrite each entry's `_hid` and embedded
    // refs. `rewriteRefs('field', …)` walks the registered paths for
    // fields (`defaultInputWidget`, `defaultDisplayWidget`, recursive
    // `fields[]`, `items`) and swaps any tempHid string / `_hid` it finds.
    const rotateKey = (hid: string): string => map.get(hid) ?? hid;
    const nextFields: Record<string, IField> = {};
    for (const [hid, value] of Object.entries(prev.fields)) {
        const newHid = rotateKey(hid);
        const rewritten = rewriteRefs('field', { ...value, _hid: newHid }, map) as IField;
        nextFields[newHid] = rewritten;
    }
    const nextWidgets: Record<string, IFieldWidget> = {};
    const nextWidgetKinds: Record<string, WidgetKind> = {};
    for (const [hid, value] of Object.entries(prev.widgets)) {
        const newHid = rotateKey(hid);
        const kind = prev.widgetKinds[hid];
        // Use the kind tag to pick the right reference set. Default to
        // `inputWidget` for untagged entries — matches the existing
        // shape-based heuristic in `computeDiff`. The two ref sets are
        // symmetric (see the comment in `references.ts`) so even a wrong
        // tag would still rewrite the relevant variant/layout paths.
        const refType = kind === 'display' ? 'displayWidget' : 'inputWidget';
        const rewritten = rewriteRefs(refType, { ...value, _hid: newHid }, map) as IFieldWidget;
        nextWidgets[newHid] = rewritten;
        if (kind) nextWidgetKinds[newHid] = kind;
    }

    // Baseline mirrors current after rotation — the data we just rewrote
    // *is* what's now on the server. Subsequent diffs start clean.
    return {
        ...prev,
        fields: nextFields,
        widgets: nextWidgets,
        widgetKinds: nextWidgetKinds,
        baselineFields: nextFields,
        baselineWidgets: nextWidgets,
        deletedFieldHids: new Set(),
        deletedWidgetHids: new Set(),
    };
}

function mapsShallowEqual<T>(a: Record<string, T>, b: Record<string, T>): boolean {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
        if (!(k in b)) return false;
        if (!isEqual(a[k], b[k])) return false;
    }
    return true;
}

function applySetWidget(
    prev: DesignerStoreState,
    widget: IFieldWidget,
    kind?: WidgetKind,
): DesignerStoreState {
    const hid = String(widget._hid);
    const sameWidget = isEqual(prev.widgets[hid], widget);
    const sameKind = kind === undefined || prev.widgetKinds[hid] === kind;
    if (sameWidget && sameKind) return prev;
    const next: DesignerStoreState = {
        ...prev,
        widgets: sameWidget ? prev.widgets : { ...prev.widgets, [hid]: widget },
    };
    if (kind !== undefined && prev.widgetKinds[hid] !== kind) {
        next.widgetKinds = { ...prev.widgetKinds, [hid]: kind };
    }
    return next;
}

function applyDeleteField(prev: DesignerStoreState, hid: string): DesignerStoreState {
    const fields = { ...prev.fields };
    delete fields[hid];
    // Strip from any parent's fields map
    for (const [pHid, parent] of Object.entries(fields)) {
        const pf = parent.fields as Record<string, string> | undefined;
        if (!pf) continue;
        let touched = false;
        const newFields: Record<string, string> = {};
        for (const [k, v] of Object.entries(pf)) {
            if (v === hid) { touched = true; continue; }
            newFields[k] = v;
        }
        // Also strip from items if it pointed at this hid
        const newParent: IField = touched
            ? ({ ...parent, fields: newFields as unknown as ISchema })
            : parent;
        const itemsHid = readItemsHid(newParent);
        if (itemsHid === hid) {
            (newParent as IField & { items?: unknown }).items = undefined;
        }
        if (touched || itemsHid === hid) fields[pHid] = newParent;
    }
    const deletedFieldHids = new Set(prev.deletedFieldHids);
    deletedFieldHids.add(hid);
    return { ...prev, fields, deletedFieldHids };
}

function applyDeleteWidget(prev: DesignerStoreState, hid: string): DesignerStoreState {
    const widgets = { ...prev.widgets };
    delete widgets[hid];
    // Strip from any field's widget refs
    const fields = { ...prev.fields };
    for (const [fHid, f] of Object.entries(fields)) {
        let touched = false;
        let next: IField = f;
        if (typeof f.defaultInputWidget === 'string' && f.defaultInputWidget === hid) {
            next = { ...next, defaultInputWidget: undefined as unknown as IFieldWidget };
            touched = true;
        }
        if (typeof f.defaultDisplayWidget === 'string' && f.defaultDisplayWidget === hid) {
            next = { ...next, defaultDisplayWidget: undefined as unknown as IFieldWidget };
            touched = true;
        }
        if (touched) fields[fHid] = next;
    }
    const deletedWidgetHids = new Set(prev.deletedWidgetHids);
    deletedWidgetHids.add(hid);
    return { ...prev, widgets, fields, deletedWidgetHids };
}

/**
 * Re-key every parent's `.fields` entry that references `childHid` so the
 * key equals `newName`. Matches by HID-VALUE (not by an old key/name), so
 * the rotation is correct even when the loaded shape used a key that
 * didn't literally match the sub's `.name` (a saved form's parent.fields
 * can carry arbitrary keys).
 *
 * No-op if the existing key already equals `newName`. Returns `true` if
 * any parent was actually rewritten.
 */
function rotateParentKeysToName(
    fields: Record<string, IField>,
    childHid: string,
    newName: string,
): boolean {
    let touched = false;
    for (const [pHid, parent] of Object.entries(fields)) {
        // Block variant keys are intentionally independent of the sub-field's
        // `name` (a variant key like `existingCustomer` may map a field named
        // `inquiryExistingCustomer`), so they must never track the name.
        if (parent.fieldType === 'block') continue;
        const pf = parent.fields as Record<string, string> | undefined;
        if (!pf) continue;
        const matchKey = Object.keys(pf).find((k) => pf[k] === childHid);
        if (!matchKey || matchKey === newName) continue;
        const newFields: Record<string, string> = {};
        for (const [k, v] of Object.entries(pf)) {
            if (k === matchKey) newFields[newName] = v;
            else if (k === newName) continue; // overwritten below by the rotation
            else newFields[k] = v;
        }
        fields[pHid] = { ...parent, fields: newFields as unknown as ISchema };
        touched = true;
    }
    return touched;
}

// ── Normalization (Input → flat store) ──────────────────────────────

function isEmbeddedField(value: unknown): value is IField {
    return !!value
        && typeof value === 'object'
        && '_hid' in value
        && 'fieldType' in value
        && typeof (value as { _hid?: unknown })._hid === 'string';
}

function isEmbeddedWidget(value: unknown): value is IFieldWidget {
    return !!value
        && typeof value === 'object'
        && '_hid' in value
        && 'widgetType' in value
        && typeof (value as { _hid?: unknown })._hid === 'string';
}

/**
 * Shallow variant of {@link normalizeFieldRecursive}: collapses the field's
 * OWN embedded refs (widgets, child-field map, items) into hid-strings,
 * but does NOT walk into children to overwrite their store entries.
 *
 * Why this exists: an incremental `setField` (`pushChange` field:update)
 * for a parent field should only update that parent's entry. The fully
 * recursive variant would also re-overwrite each embedded child in the
 * accumulators — which means an unrelated parent edit (e.g. renaming the
 * parent) clobbers in-flight child edits (the child's own pending
 * setField has already updated the store; the parent push then rolls it
 * back to whatever stale snapshot the parent carries).
 *
 * Brand-new embedded children that aren't yet in the store get seeded
 * (the "added a new child this session" case); existing entries are left
 * alone. The recursive variant is still used by {@link applySetBaseline}
 * at load time, where the walk IS the point.
 */
function normalizeFieldShallow(
    field: IField,
    fieldsAcc: Record<string, IField>,
    widgetsAcc: Record<string, IFieldWidget>,
): IField {
    let out: IField = { ...field };

    // Widget refs — only seed the accumulators when the store doesn't
    // already have a richer entry. A widget the user just configured via
    // a chooser is in the store with its full config; the parent's
    // embedded copy may be staler.
    if (isEmbeddedWidget(out.defaultInputWidget)) {
        const w = out.defaultInputWidget;
        if (!(String(w._hid) in widgetsAcc)) widgetsAcc[String(w._hid)] = w;
        out = { ...out, defaultInputWidget: String(w._hid) as unknown as IFieldWidget };
    }
    if (isEmbeddedWidget(out.defaultDisplayWidget)) {
        const w = out.defaultDisplayWidget;
        if (!(String(w._hid) in widgetsAcc)) widgetsAcc[String(w._hid)] = w;
        out = { ...out, defaultDisplayWidget: String(w._hid) as unknown as IFieldWidget };
    }

    // fields[key] — collapse embedded child IFields to hid strings, seed
    // only first-sighting children into the accumulator.
    const subSchema = (out as IField & { fields?: ISchema | Record<string, string | IField> }).fields;
    if (subSchema && typeof subSchema === 'object') {
        const replaced: Record<string, string> = {};
        for (const [key, val] of Object.entries(subSchema)) {
            // Reserved key of the schema-injected synthetic hid field
            // (unstable random hid per serialization) — never a real
            // sub-field; keeping it would surface a phantom create op.
            if (key === '_hid') continue;
            if (isEmbeddedField(val)) {
                const child = val as IField;
                const childHid = String(child._hid);
                if (!(childHid in fieldsAcc)) {
                    fieldsAcc[childHid] = normalizeFieldShallow(child, fieldsAcc, widgetsAcc);
                }
                replaced[key] = childHid;
            } else if (typeof val === 'string') {
                replaced[key] = val;
            }
        }
        out = { ...out, fields: replaced as unknown as ISchema } as IField;
    }

    // items — same first-sighting rule for the inner item field.
    const items = (out as IField & { items?: IField | string }).items;
    if (isEmbeddedField(items)) {
        const child = items as IField;
        const childHid = String(child._hid);
        if (!(childHid in fieldsAcc)) {
            fieldsAcc[childHid] = normalizeFieldShallow(child, fieldsAcc, widgetsAcc);
        }
        out = { ...out, items: childHid } as IField;
    }

    return out;
}

function normalizeFieldRecursive(
    field: IField,
    fieldsAcc: Record<string, IField>,
    widgetsAcc: Record<string, IFieldWidget>,
): IField {
    let out: IField = { ...field };

    // Widget refs
    if (isEmbeddedWidget(out.defaultInputWidget)) {
        const w = out.defaultInputWidget;
        widgetsAcc[String(w._hid)] = w;
        out = { ...out, defaultInputWidget: String(w._hid) as unknown as IFieldWidget };
    }
    if (isEmbeddedWidget(out.defaultDisplayWidget)) {
        const w = out.defaultDisplayWidget;
        widgetsAcc[String(w._hid)] = w;
        out = { ...out, defaultDisplayWidget: String(w._hid) as unknown as IFieldWidget };
    }

    // fields (Document / Block / Entity record)
    const subSchema = (out as IField & { fields?: ISchema | Record<string, string | IField> }).fields;
    if (subSchema && typeof subSchema === 'object') {
        const replaced: Record<string, string> = {};
        for (const [key, val] of Object.entries(subSchema)) {
            // Reserved key of the schema-injected synthetic hid field —
            // see normalizeFieldShallow.
            if (key === '_hid') continue;
            if (isEmbeddedField(val)) {
                const child = normalizeFieldRecursive(val as IField, fieldsAcc, widgetsAcc);
                fieldsAcc[String(child._hid)] = child;
                replaced[key] = String(child._hid);
            } else if (typeof val === 'string') {
                replaced[key] = val;
            }
        }
        out = { ...out, fields: replaced as unknown as ISchema } as IField;
    }

    // items (Multiple)
    const items = (out as IField & { items?: IField | string }).items;
    if (isEmbeddedField(items)) {
        const child = normalizeFieldRecursive(items as IField, fieldsAcc, widgetsAcc);
        fieldsAcc[String(child._hid)] = child;
        out = { ...out, items: String(child._hid) } as IField;
    }

    return out;
}

function readItemsHid(field: IField): string | undefined {
    const items = (field as IField & { items?: IField | string }).items;
    if (typeof items === 'string') return items;
    if (items && typeof items === 'object' && '_hid' in items) {
        return String((items as IField)._hid);
    }
    return undefined;
}

// ── Diff (current vs baseline) → ChangeOps ─────────────────────────

function computeDiff(state: DesignerStoreState): DesignerChange[] {
    const changes: DesignerChange[] = [];

    // Fields
    for (const [hid, current] of Object.entries(state.fields)) {
        const baseline = state.baselineFields[hid];
        if (!baseline) {
            // Create — tempHid stays as the _hid; save engine maps it.
            changes.push({
                type: 'field',
                op: ({ kind: 'create', tempHid: hid, data: current } as unknown) as ChangeOp,
            });
        } else if (!isEqual(current, baseline)) {
            changes.push({
                type: 'field',
                op: { kind: 'update', hid, data: current as unknown as Record<string, unknown> } as ChangeOp,
            });
        }
    }
    for (const hid of state.deletedFieldHids) {
        if (state.baselineFields[hid]) {
            changes.push({ type: 'field', op: { kind: 'delete', hid } });
        }
    }

    // Widgets
    const classify = (hid: string, widget: IFieldWidget | undefined): 'inputWidget' | 'displayWidget' => {
        // Explicit tag wins — set by pushChange/setWidget at the call site,
        // where the resource type is known. The shape-based heuristic is a
        // fallback for baseline-only entries whose loaded shape exposes
        // `widget.widgetType.widgetType` (rare; usually a hid string).
        const tagged = state.widgetKinds[hid];
        if (tagged === 'display') return 'displayWidget';
        if (tagged === 'input') return 'inputWidget';
        return ((widget?.widgetType as unknown as { widgetType?: string })?.widgetType === 'display')
            ? 'displayWidget'
            : 'inputWidget';
    };
    for (const [hid, current] of Object.entries(state.widgets)) {
        const baseline = state.baselineWidgets[hid];
        const type = classify(hid, current);
        if (!baseline) {
            changes.push({
                type,
                op: ({ kind: 'create', tempHid: hid, data: current } as unknown) as ChangeOp,
            });
        } else if (!isEqual(current, baseline)) {
            changes.push({
                type,
                op: { kind: 'update', hid, data: current as unknown as Record<string, unknown> } as ChangeOp,
            });
        }
    }
    for (const hid of state.deletedWidgetHids) {
        const baseline = state.baselineWidgets[hid];
        if (!baseline) continue;
        const type = classify(hid, baseline);
        changes.push({ type, op: { kind: 'delete', hid } });
    }

    return changes;
}
