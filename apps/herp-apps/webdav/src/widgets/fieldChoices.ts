import type { IMountChild } from "../types.js";

/**
 * @file The field lookups of the folder editor, pure: which fields of the record above a node fit
 * each node kind, which fields a list of records can be sorted by, where a reference leads, which fields an embedded item has, what an asset field
 * tells about its folder, and the options of the entity and asset type pickers. The fields come
 * from `/entities/<bundle>/<entity>`, which hands them out fully populated; a field that is still a
 * hid is skipped. Types are kept small and local, because the widget bundle imports nothing but
 * herp-widget and herp-ui.
 */

/** A field definition as the api hands it out. */
export type FieldDefinition = Record<string, unknown>;

/** The fields of a record by their key; a field not populated is still its hid. */
export type FieldMap = Record<string, FieldDefinition | string>;

/** A field a node can read: its key on the record and its label. */
export interface IFieldChoice {
    key: string;
    label: string;
}

/** The node kinds that read a field of the record above them. */
export type FieldNodeKind = "reference" | "items" | "asset" | "dynamicAssets";

/** An option of a picker. */
export interface IPickerOption {
    value: string;
    label: string;
}

/** What the entity picker needs of an entity from `/entities`. */
export interface IEntitySummary {
    name: string;
    label?: string;
    bundle: unknown;
}

/** What the entity picker needs of a bundle from `/bundles`. */
export interface IBundleSummary {
    _hid: unknown;
    name: string;
}

/** What the asset type picker needs of an asset type from `/asset-types`. */
export interface IAssetTypeSummary {
    _hid: unknown;
    label?: string;
    name?: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const fieldTypeOf = (field: unknown): string | undefined =>
    isObject(field) && typeof field.fieldType === "string" ? field.fieldType : undefined;

const itemTypeOf = (field: unknown): string | undefined =>
    fieldTypeOf(field) === "multiple" && isObject(field) ? fieldTypeOf(field.items) : undefined;

const byLabel = <T extends { label: string }>(list: Array<T>): Array<T> => list.sort((a, b) => a.label.localeCompare(b.label));

/** Whether a field fits a node kind. */
const FITS: Record<FieldNodeKind, (field: FieldDefinition) => boolean> = {
    reference: (field) => ["reference", "referenceMultiple"].includes(fieldTypeOf(field) ?? "") || itemTypeOf(field) === "reference",
    items: (field) => ["document", "block"].includes(itemTypeOf(field) ?? ""),
    asset: (field) => fieldTypeOf(field) === "asset" || itemTypeOf(field) === "asset",
    dynamicAssets: (field) => fieldTypeOf(field) === "dynamicDocumentValues",
};

/** A bundle and an entity name as written in a mount: `bundle__entity`. */
const ENTITY_NAME = /^([A-Za-z0-9_-]+?)__([A-Za-z0-9_-]+)$/;

/** Where the fields of a mount's entity are read; undefined while it is not named (right). */
export function entityPathOf(entity: IMountChild["entity"]): string | undefined {
    if (isObject(entity)) {
        return typeof entity.bundle === "string" && typeof entity.entity === "string" && entity.bundle && entity.entity
            ? `/entities/${entity.bundle}/${entity.entity}`
            : undefined;
    }
    const match = typeof entity === "string" ? ENTITY_NAME.exec(entity) : null;
    return match ? `/entities/${match[1]}/${match[2]}` : undefined;
}

/** The populated fields of a map, with their labels. */
export function recordFieldChoices(fields: FieldMap | undefined): Array<IFieldChoice> {
    return byLabel(Object.entries(fields ?? {})
        .filter((entry): entry is [string, FieldDefinition] => isObject(entry[1]))
        .map(([key, field]) => ({ key, label: typeof field.label === "string" && field.label ? field.label : key })));
}

/** The field types that hold one plain value, so herp can sort a list by them. */
const SORTABLE_TYPES = new Set(["string", "number", "percentage", "date", "dateOnly", "boolean", "enumeration", "serial", "phone"]);

/** The fields a list of records can be sorted by, sorted by label. */
export function sortFieldChoices(fields: FieldMap | undefined): Array<IFieldChoice> {
    return recordFieldChoices(fields).filter((choice) => SORTABLE_TYPES.has(fieldTypeOf(fields?.[choice.key]) ?? ""));
}

/** The fields a node of a kind can read, sorted by label. */
export function fieldChoices(fields: FieldMap | undefined, kind: FieldNodeKind): Array<IFieldChoice> {
    return recordFieldChoices(fields).filter((choice) => FITS[kind](fields?.[choice.key] as FieldDefinition));
}

/** `Content__crm__order` → `crm__order`. */
function entityOfContentType(type: unknown): string | undefined {
    const match = typeof type === "string" ? /^Content__(.+)$/.exec(type) : null;
    return match && ENTITY_NAME.test(match[1]) ? match[1] : undefined;
}

/** The entity a reference field leads to, as `bundle__entity`; undefined when it can lead to several. */
export function targetEntityOf(field: unknown): string | undefined {
    if (!isObject(field)) return undefined;
    switch (fieldTypeOf(field)) {
        case "reference":
            return isObject(field.reference) ? entityOfContentType(field.reference.type) : undefined;
        case "referenceMultiple": {
            const references = Array.isArray(field.references) ? field.references : [];
            return references.length === 1 && isObject(references[0]) ? entityOfContentType(references[0].type) : undefined;
        }
        case "multiple":
            return itemTypeOf(field) === "reference" ? targetEntityOf(field.items) : undefined;
        default:
            return undefined;
    }
}

/** The fields of an embedded item: of the document, or of every block variant together. */
export function itemFieldsOf(field: unknown): FieldMap | undefined {
    if (!isObject(field) || !isObject(field.items)) return undefined;
    const items = field.items;
    if (itemTypeOf(field) === "document") {
        return isObject(items.fields) ? (items.fields as FieldMap) : undefined;
    }
    if (itemTypeOf(field) === "block" && isObject(items.fields)) {
        return Object.values(items.fields).reduce<FieldMap>(
            (merged, variant) => (isObject(variant) && isObject(variant.fields) ? { ...merged, ...(variant.fields as FieldMap) } : merged),
            {},
        );
    }
    return undefined;
}

/** What an asset field tells its folder: one file or many, and the asset type uploads must have. */
export function assetPatchOf(field: unknown): { multiple?: boolean; assetType?: string } {
    if (!isObject(field)) return {};
    const single = fieldTypeOf(field) === "asset";
    const source = single ? field : field.items;
    const assetType = isObject(source) && typeof source.assetType === "string" ? source.assetType : undefined;
    return { multiple: !single, ...(assetType ? { assetType } : {}) };
}

/** The schema source a `dynamicDocumentValues` field carries. */
export function schemaSourceOf(field: unknown): { referenceField: string; schemaField: string } | undefined {
    if (fieldTypeOf(field) !== "dynamicDocumentValues" || !isObject(field) || !isObject(field.schemaSource)) return undefined;
    const { referenceField, schemaField } = field.schemaSource;
    return typeof referenceField === "string" && typeof schemaField === "string" ? { referenceField, schemaField } : undefined;
}

/** The bundle name of an entity's `bundle`: a populated bundle, or a hid looked up in the bundles. */
function bundleNameOf(bundle: unknown, bundles: ReadonlyArray<IBundleSummary>): string | undefined {
    if (isObject(bundle) && typeof bundle.name === "string" && bundle.name) return bundle.name;
    const hid = isObject(bundle) ? bundle._hid : bundle;
    return bundles.find((candidate) => String(candidate._hid) === String(hid))?.name;
}

/** The entity picker's options: `bundle__entity` with the label, sorted by label. */
export function entityOptions(entities: ReadonlyArray<IEntitySummary>, bundles: ReadonlyArray<IBundleSummary>): Array<IPickerOption> {
    return byLabel(entities.flatMap((entity) => {
        const bundle = bundleNameOf(entity.bundle, bundles);
        if (!bundle) return [];
        const value = `${bundle}__${entity.name}`;
        return [{ value, label: `${entity.label || entity.name} (${value})` }];
    }));
}

/** The asset type picker's options, sorted by label. */
export function assetTypeOptions(assetTypes: ReadonlyArray<IAssetTypeSummary>): Array<IPickerOption> {
    return byLabel(assetTypes.map((assetType) => ({ value: String(assetType._hid), label: assetType.label || assetType.name || String(assetType._hid) })));
}
