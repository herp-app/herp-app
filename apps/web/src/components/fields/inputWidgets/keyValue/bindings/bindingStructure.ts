import type { IBindingTarget, IField, ISchema } from "herp-types";
import { bindingKeyOf, parseBindingKey } from "herp-types/utils";

/**
 * @file Path derivation of the bindings widget, pure and schema-driven: which structure the
 * configured target field names (the lists on the way and the unit a binding addresses), which
 * units the form currently holds (from its field paths), which leaf fields a unit offers, the
 * target key and label of each, a stored key located again (also as the offered target it names
 * under another spelling), and a clicked field path turned into a target. The key format is
 * `herp-types/utils`' bindings key (`parseBindingKey`).
 */

/** One list on the way from the bindings field's document to the units. */
export interface IBindingLevel {
    /** Field keys from the previous list's item (or the document) to this list. */
    segments: Array<string>;
    /** The list keeps stable item ids (`options.stableItemIds`): its items are addressed by id. */
    stableIds: boolean;
}

/** The target structure a bindings field points into. */
export interface IBindingStructure {
    /** Data path of the bindings field's own document; every path starts here. */
    base: Array<string>;
    /** The lists on the way to the units, outermost first. */
    levels: Array<IBindingLevel>;
    /** Field keys from the last list's item (or the document) to the unit; empty when the item is the unit. */
    tail: Array<string>;
    /** The unit's field: a block or a document. */
    unit: IField;
}

/** A unit the form holds: an item of the last list, or the single block/document. */
export interface IBindingUnit {
    /** Data path of the unit. */
    path: string;
    /** Data path of the item whose `_hid` is the unit's id; undefined without lists. */
    itemPath?: string;
    /** The unit's position, one index per list level. */
    indices: Array<number>;
}

/** A unit with the state the widget reads for it. */
export interface IBindingUnitState extends IBindingUnit {
    /** The item's stable id, when it has one. */
    itemId?: string;
    /** The selected block of a block unit. */
    blockKey?: string;
}

/** A field inside a unit that a binding can target. */
export interface IBindingLeaf {
    /** Dot path inside the unit, block key first for a block. */
    path: string;
    field: IField;
    /** Labels along the path (the block's label first for a block). */
    labels: Array<string>;
}

/** One target the widget offers. */
export interface IBindingOption {
    key: string;
    unitLabel: string;
    fieldLabel: string;
    /** Addressed by position: reordering the list moves the binding to another item. */
    byPosition: boolean;
    unit: IBindingUnitState;
    leaf: IBindingLeaf;
}

const INDEX = /^\d+$/;

function isField(value: unknown): value is IField {
    return typeof value === "object" && value !== null && typeof (value as { fieldType?: unknown }).fieldType === "string";
}

/** The sub-fields of a document or block (a block's are its variants). */
function fieldsOf(field: IField | undefined): ISchema | undefined {
    const fields = (field as { fields?: unknown } | undefined)?.fields;
    return typeof fields === "object" && fields !== null ? fields as ISchema : undefined;
}

function itemsOf(field: IField): IField | undefined {
    const items = (field as { items?: unknown }).items;
    return isField(items) ? items : undefined;
}

function isStructure(field: IField): boolean {
    return field.fieldType === "block" || field.fieldType === "document";
}

/** The fields of the document a data path ends in: list positions step into the items. */
function documentFieldsAt(schema: ISchema, dataPath: Array<string>): ISchema | undefined {
    let fields: ISchema | undefined = schema;
    let field: IField | undefined;
    for (const segment of dataPath) {
        if (INDEX.test(segment)) {
            const items = field && field.fieldType === "multiple" ? itemsOf(field) : undefined;
            if (!items) return undefined;
            field = items;
            fields = fieldsOf(items);
            continue;
        }
        const next: unknown = fields?.[segment];
        if (!isField(next)) return undefined;
        field = next;
        fields = fieldsOf(next);
    }
    return fields;
}

/**
 * The structure `targetField` (field keys from the bindings field's document) names. Undefined
 * when the path leaves the schema or ends in a field that is no structure (a unit must be a block
 * or a document, or a list of them).
 */
export function resolveBindingStructure(schema: ISchema, bindingsPath: Array<string>, targetField: string): IBindingStructure | undefined {
    const segments = targetField.split(".").map((segment) => segment.trim());
    if (segments.some((segment) => segment.length === 0)) return undefined;
    const base = bindingsPath.slice(0, -1);
    let fields = documentFieldsAt(schema, base);
    const levels: Array<IBindingLevel> = [];
    let pending: Array<string> = [];
    let unit: IField | undefined;
    for (const segment of segments) {
        const next: unknown = fields?.[segment];
        if (!isField(next)) return undefined;
        pending.push(segment);
        if (next.fieldType === "multiple") {
            const items = itemsOf(next);
            if (!items) return undefined;
            levels.push({ segments: pending, stableIds: Boolean((next.options as { stableItemIds?: boolean } | undefined)?.stableItemIds) });
            pending = [];
            unit = items;
        } else {
            unit = next;
        }
        fields = fieldsOf(unit);
    }
    if (!unit || !isStructure(unit)) return undefined;
    return { base, levels, tail: pending, unit };
}

/** The positions a list at `listPath` holds, from the form's field paths, in list order. */
function positionsAt(listPath: string, fieldPaths: Array<string>): Array<number> {
    const prefix = `${listPath}.`;
    const found = new Set<number>();
    for (const fieldPath of fieldPaths) {
        if (!fieldPath.startsWith(prefix)) continue;
        const match = /^(\d+)(?:\.|$)/.exec(fieldPath.slice(prefix.length));
        if (match) found.add(Number(match[1]));
    }
    return [...found].sort((a, b) => a - b);
}

/** The units the form holds right now, found in its field paths (list order). */
export function unitsOf(structure: IBindingStructure, fieldPaths: Array<string>): Array<IBindingUnit> {
    const units: Array<IBindingUnit> = [];
    const expand = (prefix: Array<string>, level: number, indices: Array<number>): void => {
        if (level === structure.levels.length) {
            const path = [...prefix, ...structure.tail].join(".");
            if (!fieldPaths.some((fieldPath) => fieldPath === path || fieldPath.startsWith(`${path}.`))) return;
            units.push(structure.levels.length > 0 ? { path, itemPath: prefix.join("."), indices } : { path, indices });
            return;
        }
        const listPath = [...prefix, ...structure.levels[level].segments];
        for (const position of positionsAt(listPath.join("."), fieldPaths)) {
            expand([...listPath, String(position)], level + 1, [...indices, position]);
        }
    };
    expand(structure.base, 0, []);
    return units;
}

function labelOf(field: IField, key: string): string {
    return typeof field.label === "string" && field.label.trim() !== "" ? field.label : key;
}

/** The leaves below a document's fields: documents and blocks are walked, everything else is a leaf. */
function leavesBelow(fields: ISchema, path: Array<string>, labels: Array<string>, out: Array<IBindingLeaf>): void {
    for (const [key, field] of Object.entries(fields)) {
        if (key === "_hid" || !isField(field)) continue;
        const nextPath = [...path, key];
        const nextLabels = [...labels, labelOf(field, key)];
        const sub = isStructure(field) ? fieldsOf(field) : undefined;
        if (sub) leavesBelow(sub, nextPath, nextLabels, out);
        else out.push({ path: nextPath.join("."), field, labels: nextLabels });
    }
}

/** The leaf fields of a unit: a block's selected variant (block key first), or a document's fields. */
export function leavesOf(unit: IField, blockKey: string | undefined): Array<IBindingLeaf> {
    const out: Array<IBindingLeaf> = [];
    if (unit.fieldType === "block") {
        if (!blockKey) return out;
        const variant: unknown = fieldsOf(unit)?.[blockKey];
        if (!isField(variant)) return out;
        const sub = isStructure(variant) ? fieldsOf(variant) : undefined;
        if (sub) leavesBelow(sub, [blockKey], [labelOf(variant, blockKey)], out);
        else out.push({ path: blockKey, field: variant, labels: [labelOf(variant, blockKey)] });
        return out;
    }
    const fields = fieldsOf(unit);
    if (fields) leavesBelow(fields, [], [], out);
    return out;
}

/** Whether a leaf path is admitted by the configured bindable fields (all when none). */
export function isBindable(path: string, bindableFields: Array<string> | undefined): boolean {
    const entries = (bindableFields ?? []).map((entry) => entry.trim()).filter((entry) => entry.length > 0);
    if (entries.length === 0) return true;
    return entries.some((entry) => path === entry || path.startsWith(`${entry}.`));
}

/** The target of a unit's leaf: by stable id where the list keeps ids, else by position. */
function targetOf(structure: IBindingStructure, unit: IBindingUnitState, path: string): { target: IBindingTarget; byPosition: boolean } {
    if (structure.levels.length === 0) return { target: { path }, byPosition: false };
    const lastLevel = structure.levels[structure.levels.length - 1];
    if (lastLevel.stableIds && unit.itemId) return { target: { itemId: unit.itemId, path }, byPosition: false };
    return { target: { indices: unit.indices, path }, byPosition: true };
}

function unitLabelOf(structure: IBindingStructure, unit: IBindingUnitState, translate: (text: string) => string): string {
    const position = structure.levels.length > 0 ? `#${unit.indices.map((index) => index + 1).join(".")}` : "";
    const variant: unknown = structure.unit.fieldType === "block" && unit.blockKey ? fieldsOf(structure.unit)?.[unit.blockKey] : undefined;
    const block = isField(variant) && unit.blockKey ? translate(labelOf(variant, unit.blockKey)) : "";
    return [position, block].filter((part) => part.length > 0).join(" ");
}

function optionOf(structure: IBindingStructure, unit: IBindingUnitState, leaf: IBindingLeaf, translate: (text: string) => string): IBindingOption {
    const { target, byPosition } = targetOf(structure, unit, leaf.path);
    // A block's own label already names the unit; the field label starts below it.
    const fieldLabels = structure.unit.fieldType === "block" ? leaf.labels.slice(1) : leaf.labels;
    return {
        key: bindingKeyOf(target),
        unitLabel: unitLabelOf(structure, unit, translate),
        fieldLabel: (fieldLabels.length > 0 ? fieldLabels : leaf.labels).map(translate).join(" · "),
        byPosition,
        unit,
        leaf,
    };
}

/** Every target the widget offers, unit by unit in list order. */
export function targetOptionsOf(structure: IBindingStructure, units: Array<IBindingUnitState>, bindableFields: Array<string> | undefined, translate: (text: string) => string): Array<IBindingOption> {
    const options: Array<IBindingOption> = [];
    for (const unit of units) {
        for (const leaf of leavesOf(structure.unit, unit.blockKey)) {
            if (isBindable(leaf.path, bindableFields)) options.push(optionOf(structure, unit, leaf, translate));
        }
    }
    return options;
}

/** A stored key with its parsed target and the unit it names (undefined when that unit is gone). */
export function locateBinding(key: string, structure: IBindingStructure, units: Array<IBindingUnitState>): { target: IBindingTarget; unit?: IBindingUnitState } | undefined {
    const target = parseBindingKey(key, structure.levels.length);
    if (!target) return undefined;
    const unit = units.find((candidate) => {
        if (structure.levels.length === 0) return true;
        if (target.itemId) return candidate.itemId === target.itemId;
        return target.indices !== undefined && target.indices.length === candidate.indices.length && target.indices.every((index, i) => index === candidate.indices[i]);
    });
    return { target, unit };
}

/**
 * The offered target a stored key names: the option with that key, or the option of the same unit
 * and field when the key spells it differently — by position although the item has a stable id by
 * now (a binding made before the item was saved still resolves by position), or with slashes in
 * the path. `byPosition` says whether the stored key itself addresses by position. Undefined when
 * the key's unit or field is not on offer.
 */
export function locateOption(key: string, structure: IBindingStructure, units: Array<IBindingUnitState>, options: Array<IBindingOption>): { option: IBindingOption; byPosition: boolean } | undefined {
    if (!key) return undefined;
    const own = options.find((option) => option.key === key);
    if (own) return { option: own, byPosition: own.byPosition };
    const located = locateBinding(key, structure, units);
    const unitPath = located?.unit?.path;
    if (!located || unitPath === undefined) return undefined;
    const option = options.find((candidate) => candidate.unit.path === unitPath && candidate.leaf.path === located.target.path);
    return option ? { option, byPosition: located.target.indices !== undefined } : undefined;
}

/**
 * The target of a clicked field (`data-field-path`): the bindable leaf of the unit the path lies
 * in — the leaf itself, or the leaf the click landed inside (an item of a list leaf). Undefined
 * outside the units, on a unit itself, or on a field that may not be bound.
 */
export function targetOfFieldPath(fieldPath: string, structure: IBindingStructure, units: Array<IBindingUnitState>, bindableFields: Array<string> | undefined, translate: (text: string) => string): IBindingOption | undefined {
    const unit = units.find((candidate) => fieldPath.startsWith(`${candidate.path}.`));
    if (!unit) return undefined;
    const inside = fieldPath.slice(unit.path.length + 1);
    const leaves = leavesOf(structure.unit, unit.blockKey).filter((leaf) => isBindable(leaf.path, bindableFields));
    const leaf = leaves.find((candidate) => candidate.path === inside)
        ?? leaves.find((candidate) => inside.startsWith(`${candidate.path}.`));
    return leaf ? optionOf(structure, unit, leaf, translate) : undefined;
}
