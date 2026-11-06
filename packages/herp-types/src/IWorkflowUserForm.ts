import type { IField, IFieldWidget } from "./IFields.js";
import type { IForm } from "./IForm.js";
import type { ILayout } from "./ILayout.js";
import type { ISchema } from "./ISchema.js";

/**
 * @file The self-contained form blob of workflow nodes (Ask-user forms, any `schema` field):
 * tolerant parsing and hydration back to an embedded ISchema, shared by the API, apps and designer.
 */

/**
 * Self-contained form definition of an Ask-user-input workflow node
 * (`config.formSchema`). Produced by the inline Form Designer session in the
 * workflow designer: instead of persisting fields/form/layout/widgets as REST
 * resources, the whole resulting resource set is serialized into this blob.
 * The set is sufficient to reconstruct the designer session AND to render /
 * validate the form at runtime without any registered configuration.
 *
 * Storage shape mirrors the designer's flat store (see DesignerStore):
 *   - `fields` / `widgets` are FLAT documents — cross-references
 *     (`field.fields[name]`, `field.items`, `field.defaultInputWidget`, …)
 *     are hid strings into these lists, never embedded copies.
 *   - `form` is the wire shape the designer save emits: `entity` carries the
 *     blob's SYNTHETIC entity whose `fields` map keys the top-level fields by
 *     name (values are hid strings into `fields`); `layouts[].layout` is the
 *     hid of `layout`.
 *   - `layout` snapshots the main layout document (template or custom) so
 *     rendering never needs a `/layouts` fetch.
 *
 * Hydration back to the embedded shape happens only on read
 * ({@link workflowUserFormSchema}).
 */
export interface IWorkflowUserForm {
    /** Flat field documents; references between them are hid strings. */
    fields: IField[];
    /** Form document (wire shape, synthetic embedded entity). */
    form: IForm;
    /** Snapshot of the form's main layout document. */
    layout?: ILayout;
    /** Flat widget documents referenced from `fields` / `form` slots. */
    widgets?: IFieldWidget[];
}

/**
 * Tolerant reading of an Ask-user-input `formSchema` config value, shared by
 * the API (node execution + task submission validation) and the designer's
 * form widget. Accepted shapes:
 *   - the {@link IWorkflowUserForm} blob (the designer's storage format),
 *   - a legacy plain {@link ISchema} map of embedded field definitions
 *     (hand-written configs from before the inline designer existed),
 *   - absent / empty object → `empty` (no form configured yet).
 * UNREADABLE values yield `undefined` — callers must fail loudly instead of
 * silently validating against an empty schema (precedent:
 * `parseWorkflowConditions`).
 */
export type ParsedWorkflowUserForm =
    | { kind: "blob"; blob: IWorkflowUserForm }
    | { kind: "legacy"; schema: ISchema }
    | { kind: "empty" };

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

function isFieldDefinition(value: unknown): value is IField {
    return isRecord(value) && typeof value.fieldType === "string" && typeof value.name === "string";
}

export function parseWorkflowUserForm(value: unknown): ParsedWorkflowUserForm | undefined {
    if (value === undefined || value === null) return { kind: "empty" };
    if (!isRecord(value)) return undefined;
    const keys = Object.keys(value);
    if (keys.length === 0) return { kind: "empty" };
    // Blob shape: a `fields` array next to a `form` object carrying an entity.
    if (Array.isArray(value.fields) && isRecord(value.form) && isRecord(value.form.entity)) {
        if (!value.fields.every(isFieldDefinition)) return undefined;
        if (value.layout !== undefined && !isRecord(value.layout)) return undefined;
        if (value.widgets !== undefined && !Array.isArray(value.widgets)) return undefined;
        return { kind: "blob", blob: value as unknown as IWorkflowUserForm };
    }
    // Legacy shape: every entry is an embedded field definition.
    if (keys.every((key) => isFieldDefinition(value[key]))) {
        return { kind: "legacy", schema: value as unknown as ISchema };
    }
    return undefined;
}

// ── Hydration (flat blob → embedded ISchema) ──────────────────────────

type FlatFieldMap = Map<string, IField>;
type FlatWidgetMap = Map<string, IFieldWidget>;

function hidOf(value: unknown): string | undefined {
    if (typeof value === "string") return value;
    if (isRecord(value) && typeof value._hid === "string") return value._hid;
    return undefined;
}

/**
 * Rebuild the embedded shape of one flat field: sub-field references
 * (`fields[name]`, `items`) and widget references (`defaultInputWidget`,
 * `defaultDisplayWidget`) are replaced by their documents from the blob's
 * flat lists. A missing FIELD reference is a broken blob and throws (the
 * validation/rendering result would silently lose a field otherwise); a
 * missing widget reference stays a hid string — widgets are presentation
 * only and may legitimately reference a registered (non-blob) widget.
 * Cycle-safe via `visited` (revisited fields are returned un-recursed).
 */
function hydrateFlatField(
    field: IField,
    fields: FlatFieldMap,
    widgets: FlatWidgetMap,
    visited: Set<string>,
): IField {
    const hid = hidOf(field._hid) ?? "";
    if (hid && visited.has(hid)) return field;
    const nextVisited = hid ? new Set(visited).add(hid) : visited;
    let out: IField = { ...field };

    const resolveField = (ref: unknown, position: string): IField => {
        if (isFieldDefinition(ref)) return hydrateFlatField(ref, fields, widgets, nextVisited);
        const refHid = hidOf(ref);
        const target = refHid ? fields.get(refHid) : undefined;
        if (!target) {
            throw new Error(
                `Workflow user form is broken: ${position} references field "${String(refHid)}" `
                + "which is not part of the blob's field list",
            );
        }
        return hydrateFlatField(target, fields, widgets, nextVisited);
    };

    const subSchema = (out as IField & { fields?: Record<string, unknown> }).fields;
    if (isRecord(subSchema)) {
        const embedded: Record<string, IField> = {};
        for (const [key, ref] of Object.entries(subSchema)) {
            embedded[key] = resolveField(ref, `field "${hid}" → fields.${key}`);
        }
        out = { ...out, fields: embedded as unknown as ISchema } as IField;
    }

    // `items` names the repeated field (multiple, keyValue) only as a hid or an embedded
    // definition — the designer store's rule. An enumeration's `items` is its value map and stays.
    const items = (out as IField & { items?: unknown }).items;
    if (typeof items === "string" || isFieldDefinition(items) || (isRecord(items) && typeof items._hid === "string")) {
        out = { ...out, items: resolveField(items, `field "${hid}" → items`) } as IField;
    }

    for (const widgetKey of ["defaultInputWidget", "defaultDisplayWidget"] as const) {
        const ref = (out as IField & Record<string, unknown>)[widgetKey];
        const refHid = hidOf(ref);
        if (typeof ref === "string" && refHid) {
            const widget = widgets.get(refHid);
            if (widget) out = { ...out, [widgetKey]: widget } as IField;
        }
    }

    return out;
}

/**
 * The embedded {@link ISchema} a parsed `formSchema` value validates /
 * renders against — keyed like the blob's entity fields map (top-level
 * fields by name) resp. the legacy schema's own keys. The v1 contract
 * validates against ALL of the blob's entity fields (the designer's
 * entity-fields sync keys exactly the fields placed on the form's canvas);
 * form-level narrowing to the currently-slotted subset is intentionally not
 * applied. Throws on broken field references — a submission must never be
 * validated against a silently-shrunken schema.
 */
export function workflowUserFormSchema(parsed: ParsedWorkflowUserForm): ISchema {
    if (parsed.kind === "empty") return {};
    if (parsed.kind === "legacy") return parsed.schema;
    const { blob } = parsed;
    const fields: FlatFieldMap = new Map();
    for (const field of blob.fields) {
        const hid = hidOf(field._hid);
        if (hid) fields.set(hid, field);
    }
    const widgets: FlatWidgetMap = new Map();
    for (const widget of blob.widgets ?? []) {
        const hid = hidOf(widget._hid);
        if (hid) widgets.set(hid, widget);
    }
    const entityFields = (blob.form.entity as { fields?: Record<string, unknown> }).fields ?? {};
    const out: Record<string, IField> = {};
    for (const [name, ref] of Object.entries(entityFields)) {
        const refHid = hidOf(ref);
        const flat = isFieldDefinition(ref) ? ref : refHid ? fields.get(refHid) : undefined;
        if (!flat) {
            throw new Error(
                `Workflow user form is broken: entity field "${name}" references "${String(refHid)}" `
                + "which is not part of the blob's field list",
            );
        }
        out[name] = hydrateFlatField(flat, fields, widgets, new Set());
    }
    return out as unknown as ISchema;
}
