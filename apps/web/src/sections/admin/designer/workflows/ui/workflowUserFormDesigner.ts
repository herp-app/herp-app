import type {
    IEntity, IField, IFieldWidget, IForm, ILayout, ISchema, IValues,
    IWorkflowUserForm, ParsedWorkflowUserForm,
} from 'herp-types';
import { workflowUserFormSchema } from 'herp-types';
import type { DesignerChange } from '../../_shared/save/references';
import { getHid } from '../../../../../utils/helper';

/**
 * Pure helpers around the Ask-user-input node's inline Form Designer session
 * (see WorkflowFormSchemaWidget):
 *
 *   blob → designer seed   {@link buildDesignerSeedForm} rebuilds the
 *     embedded `IForm` the REAL FormDesigner mounts from the flat
 *     {@link IWorkflowUserForm} blob (hydrated entity fields, embedded
 *     main layout). `normalizeForResolver` + `setBaseline` inside the
 *     designer then re-flatten it into the DesignerStore — no REST fetch
 *     is needed to reconstruct the session.
 *
 *   designer session → blob   {@link serializeWorkflowUserForm} folds the
 *     session state (DesignerStore current maps + the DesignerSave
 *     change-set's form/entity/layout ops) back into the flat blob and
 *     rotates every in-flight `__tmp_*` hid to a stable `*.workflow_*`
 *     hid, so persisted blobs never carry pending-create semantics.
 *
 * Everything here is pure — no network, no persistence. The blob is the
 * ONLY output of an inline designer session.
 */

export const ASK_USER_NODE_TYPE = 'workflow/data/askUser';

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/** Stable hids of the synthetic form / entity documents a fresh inline
 *  session starts from. They never exist as REST resources. */
export const WORKFLOW_USER_FORM_HID = 'Form.workflowUserForm';
export const WORKFLOW_USER_FORM_ENTITY_HID = 'Entity.workflowUserForm';

function syntheticEntity(fields: ISchema): IEntity {
    return {
        _hid: WORKFLOW_USER_FORM_ENTITY_HID,
        type: 'entity',
        bundle: BUNDLE,
        name: 'workflowUserForm',
        label: 'Form fields',
        fields,
    } as IEntity;
}

function syntheticForm(entity: IEntity): IForm {
    return {
        _hid: WORKFLOW_USER_FORM_HID,
        type: 'form',
        bundle: BUNDLE,
        name: 'workflowUserForm',
        label: 'User input form',
        entity,
        layouts: [],
    } as unknown as IForm;
}

/** Legacy hand-written field definitions may lack an `_hid`; the designer
 *  needs one on every field (store keys, placement references). Derived from
 *  the schema key so re-opens are stable. */
function ensureFieldHid(field: IField, key: string): IField {
    if (typeof field._hid === 'string' && field._hid.length > 0) return field;
    return { ...field, _hid: `Field.workflowLegacy_${key}` };
}

// ── Blob → designer seed ─────────────────────────────────────────────

/**
 * The embedded `IForm` the FormDesigner mounts for a parsed `formSchema`
 * value. Throws on broken blobs (missing field references) — the widget
 * catches and falls back to the raw editor instead of opening a designer
 * that would silently drop data.
 */
export function buildDesignerSeedForm(parsed: ParsedWorkflowUserForm): IForm {
    if (parsed.kind === 'empty') {
        return syntheticForm(syntheticEntity({} as ISchema));
    }
    if (parsed.kind === 'legacy') {
        const hydrated: Record<string, IField> = {};
        for (const [key, field] of Object.entries(parsed.schema)) {
            hydrated[key] = ensureFieldHid(field, key);
        }
        return syntheticForm(syntheticEntity(hydrated as unknown as ISchema));
    }
    const { blob } = parsed;
    // Hydrates the flat entity-fields map back to embedded IField trees —
    // exactly what normalizeForResolver walks to seed the DesignerStore.
    const hydrated = workflowUserFormSchema(parsed);
    const entity: IEntity = {
        ...(blob.form.entity as unknown as IEntity),
        fields: hydrated,
    };
    // Re-embed the snapshotted main layout so FormDesignerInner's
    // `chosenLayout` starts from the persisted layout doc (the wire shape
    // carries only its hid).
    const layouts = (blob.form.layouts ?? []).map((entry) => {
        const layoutHid = getHid((entry as { layout?: unknown }).layout);
        if (blob.layout && layoutHid && getHid(blob.layout) === layoutHid) {
            return { ...entry, layout: blob.layout };
        }
        return entry;
    });
    return { ...blob.form, entity, layouts } as unknown as IForm;
}

// ── Designer session → blob ──────────────────────────────────────────

/** Rotate an in-flight designer tempHid (`__tmp_<type>_<suffix>`) to a
 *  stable blob hid. Deterministic per tempHid, so every occurrence across
 *  the blob rotates to the same value without a pre-collected map. */
export function stableHidFromTempHid(tempHid: string): string {
    const match = /^__tmp_([A-Za-z]+)_(.+)$/.exec(tempHid);
    if (!match) return tempHid;
    const [, type, suffix] = match;
    const prefix = type === 'inputWidget' || type === 'displayWidget'
        ? 'FieldWidget'
        : type.charAt(0).toUpperCase() + type.slice(1);
    return `${prefix}.workflow_${suffix}`;
}

function isTempHidString(value: unknown): value is string {
    return typeof value === 'string' && value.startsWith('__tmp_');
}

/** Deep-rotate every `__tmp_*` string (values AND object keys) in a JSON
 *  tree to its stable counterpart. Returns a fresh structure. */
export function rotateTempHids<T>(value: T): T {
    const walk = (node: unknown): unknown => {
        if (isTempHidString(node)) return stableHidFromTempHid(node);
        if (Array.isArray(node)) return node.map(walk);
        if (node && typeof node === 'object') {
            const out: Record<string, unknown> = {};
            for (const [key, entry] of Object.entries(node as Record<string, unknown>)) {
                out[isTempHidString(key) ? stableHidFromTempHid(key) : key] = walk(entry);
            }
            return out;
        }
        return node;
    };
    return walk(value) as T;
}

/** Latest data of an update/create op per resource type, keyed by (temp)hid. */
function opDataByHid(changes: DesignerChange[], type: DesignerChange['type']): Map<string, unknown> {
    const out = new Map<string, unknown>();
    for (const change of changes) {
        if (change.type !== type || change.op.kind === 'delete') continue;
        out.set(change.op.kind === 'create' ? change.op.tempHid : change.op.hid, change.op.data);
    }
    return out;
}

/** Flatten an entity `fields` map (embedded IField or hid string per name)
 *  to the blob's name → hid-string map. Entries without a resolvable hid
 *  are dropped (they could never be hydrated back). */
function flattenEntityFields(fields: Record<string, unknown> | undefined): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [name, ref] of Object.entries(fields ?? {})) {
        const hid = getHid(ref);
        if (hid) out[name] = hid;
    }
    return out;
}

/** The wire shape of a seed form (embedded entity/layouts collapsed to
 *  hid strings) — the same shape FormSync's `form:update` op carries, used
 *  as the fallback when the session pushed no form op. */
function wireFormFromSeed(seedForm: IForm): IValues {
    const layouts = (seedForm.layouts ?? []).map((entry) => ({
        ...entry,
        layout: getHid((entry as { layout?: unknown }).layout),
    }));
    return {
        ...seedForm,
        entity: getHid(seedForm.entity),
        layouts,
    } as unknown as IValues;
}

export interface ISerializeWorkflowUserFormArgs {
    /** The exact `IForm` the designer session was mounted with. */
    seedForm: IForm;
    /** The blob's layout snapshot the session was seeded from (if any). */
    seedLayout?: ILayout;
    /** DesignerStore current maps (DesignerSaveRef.getStoreState()). */
    storeFields: Record<string, IField>;
    storeWidgets: Record<string, IFieldWidget>;
    /** DesignerSave change-set (DesignerSaveRef.getChanges()) — source of
     *  the form / entity / layout snapshots; field & widget state comes from
     *  the store maps (the canonical source, mirroring DesignerSave.save). */
    changes: DesignerChange[];
    /** `/layouts` documents by hid — embeds a template main layout into the
     *  blob so runtime rendering needs no fetch. */
    layoutsByHid?: Record<string, ILayout>;
}

/**
 * Serialize an inline designer session into the {@link IWorkflowUserForm}
 * blob. Pure — this NEVER persists anything; the blob replaces the REST
 * save entirely. All fields/widgets known to the session's store are kept
 * (v1 keeps unplaced fields too — the entity map, synced to placements by
 * EntityFieldsSync, decides what a submission validates against).
 */
export function serializeWorkflowUserForm(args: ISerializeWorkflowUserFormArgs): IWorkflowUserForm {
    const { seedForm, seedLayout, storeFields, storeWidgets, changes, layoutsByHid } = args;

    const formOps = opDataByHid(changes, 'form');
    const entityOps = opDataByHid(changes, 'entity');
    const layoutOps = opDataByHid(changes, 'layout');

    // Latest form snapshot — the session pushes at most one form op (keyed
    // by the seed form's hid); fall back to the seed's wire shape.
    const wireForm = (formOps.get(getHid(seedForm)) ?? wireFormFromSeed(seedForm)) as IValues;

    // Entity fields: latest entity op wins (EntityFieldsSync), else seed.
    const entityOpData = entityOps.get(getHid(seedForm.entity)) as { fields?: Record<string, unknown> } | undefined;
    const entityFields = flattenEntityFields(
        entityOpData?.fields ?? (seedForm.entity?.fields as unknown as Record<string, unknown>),
    );
    const entity: IEntity = {
        ...(seedForm.entity as unknown as IEntity),
        fields: entityFields as unknown as ISchema,
    };

    // Main layout document: a pending layout op (custom fork / structural
    // edit) wins, then the seed's snapshot, then the fetched layout list
    // (template main layouts).
    const layoutEntries = (wireForm.layouts as Array<{ layout?: unknown }> | undefined) ?? [];
    const mainLayoutHid = layoutEntries.length > 0 ? getHid(layoutEntries[0].layout) : '';
    const layout = mainLayoutHid
        ? (layoutOps.get(mainLayoutHid) as ILayout | undefined)
            ?? (seedLayout && getHid(seedLayout) === mainLayoutHid ? seedLayout : undefined)
            ?? layoutsByHid?.[mainLayoutHid]
        : undefined;

    const blob: IWorkflowUserForm = {
        fields: Object.values(storeFields),
        form: { ...wireForm, entity } as unknown as IForm,
        ...(layout ? { layout } : {}),
        widgets: Object.values(storeWidgets),
    };
    return rotateTempHids(blob);
}

// ── Blob completion (referenced library fields) ─────────────────────

/** Field hids the blob references but does not CARRY: existing library
 *  fields placed via the designer's chooser stay references (the session
 *  store only holds loaded/created field docs). A blob must be
 *  self-contained — the api validates submissions against it without any
 *  registry access. */
export function missingBlobFieldHids(blob: IWorkflowUserForm): string[] {
    const known = new Set(blob.fields.map((field) => getHid(field)).filter(Boolean));
    const missing = new Set<string>();
    const refHid = (ref: unknown) => {
        const hid = typeof ref === 'string' ? ref : '';
        if (hid.startsWith('Field') && !known.has(hid)) missing.add(hid);
    };
    const walkField = (field: IField) => {
        const sub = (field as IField & { fields?: Record<string, unknown> }).fields;
        if (sub && typeof sub === 'object') {
            for (const ref of Object.values(sub)) {
                if (ref && typeof ref === 'object') walkField(ref as IField);
                else refHid(ref);
            }
        }
        const items = (field as IField & { items?: unknown }).items;
        if (items && typeof items === 'object') walkField(items as IField);
        else if (items) refHid(items);
    };
    const entityFields = (blob.form.entity as { fields?: Record<string, unknown> }).fields ?? {};
    for (const ref of Object.values(entityFields)) {
        if (ref && typeof ref === 'object') walkField(ref as IField);
        else refHid(ref);
    }
    for (const field of blob.fields) walkField(field);
    return Array.from(missing);
}

/**
 * Fetch-complete a blob: pull referenced-but-missing field documents into
 * `fields` (iterating to closure — fetched documents may reference further
 * fields). Failures are tolerated per hid; the caller's hydration then
 * reports what is still broken.
 */
export async function completeBlobFields(
    blob: IWorkflowUserForm,
    fetchField: (hid: string) => Promise<IField | undefined>,
): Promise<IWorkflowUserForm> {
    const fields = [...blob.fields];
    const attempted = new Set<string>();
    for (let round = 0; round < 3; round++) {
        const missing = missingBlobFieldHids({ ...blob, fields })
            .filter((hid) => !attempted.has(hid));
        if (missing.length === 0) break;
        const fetched = await Promise.all(missing.map((hid) => fetchField(hid).catch(() => undefined)));
        let added = false;
        fetched.forEach((field, index) => {
            attempted.add(missing[index]);
            if (field && typeof field.fieldType === 'string') {
                fields.push(field);
                added = true;
            }
        });
        if (!added) break;
    }
    return fields.length === blob.fields.length ? blob : { ...blob, fields };
}

// ── Sidebar summary ──────────────────────────────────────────────────

export interface IWorkflowUserFormSummaryEntry {
    name: string;
    label: string;
    fieldType: string;
}

/** Compact field list for the sidebar summary. Robust against broken
 *  blobs — unresolvable references are skipped, never thrown. */
export function workflowUserFormSummary(parsed: ParsedWorkflowUserForm): IWorkflowUserFormSummaryEntry[] {
    if (parsed.kind === 'empty') return [];
    const entry = (field: IField): IWorkflowUserFormSummaryEntry => ({
        name: field.name,
        label: field.label || field.name,
        fieldType: field.fieldType,
    });
    if (parsed.kind === 'legacy') {
        return Object.values(parsed.schema).map(entry);
    }
    const byHid = new Map<string, IField>();
    for (const field of parsed.blob.fields) {
        const hid = getHid(field);
        if (hid) byHid.set(hid, field);
    }
    const out: IWorkflowUserFormSummaryEntry[] = [];
    const entityFields = (parsed.blob.form.entity as { fields?: Record<string, unknown> }).fields ?? {};
    for (const ref of Object.values(entityFields)) {
        const field = typeof ref === 'object' && ref !== null
            ? (ref as IField)
            : byHid.get(getHid(ref));
        if (field && typeof field.fieldType === 'string') out.push(entry(field));
    }
    return out;
}
