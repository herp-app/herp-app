import type { IField, IFieldMultiple } from 'herp-types';
import type { FieldTypes } from '../../../fields/fieldsEmptyData';
import type { DesignerChange } from '../save/references';
import getFieldDataEmpty from '../../../fields/fieldsEmptyData';
import { createNewSubField } from '../save/subFieldFactory';

/**
 * @file The field kinds the add-field dialog offers and how each becomes a new field.
 *
 * A choice is a field type, optionally with the type of its list items: "Links to records" is a
 * `multiple` whose items are a `referenceMultiple`, created in one go so the list is usable right
 * away — and optional, so records without a link save and an entity that already holds records
 * takes the field without asking for a fill value. A new `referenceMultiple` names no entity — it links a record of any content entity until
 * an admin narrows it in the field editor. `nameAddFieldDraft` applies the data key and label the
 * user entered, the items of a list included.
 */

export interface AddFieldChoice {
    /** Option text in the type selection. */
    label: string;
    /** Field type of the new field. */
    fieldType: FieldTypes;
    /** For a `multiple`: the type of its items (default: a text item). */
    itemsType?: FieldTypes;
}

/** The kinds offered, keyed by the value the type selection stores. */
export const ADD_FIELD_CHOICES: Readonly<Record<string, AddFieldChoice>> = {
    string: { label: 'Text', fieldType: 'string' },
    number: { label: 'Number', fieldType: 'number' },
    boolean: { label: 'Yes / No', fieldType: 'boolean' },
    date: { label: 'Date', fieldType: 'date' },
    enumeration: { label: 'Selection', fieldType: 'enumeration' },
    reference: { label: 'Reference', fieldType: 'reference' },
    referenceMultiple: { label: 'Link to a record (any entity)', fieldType: 'referenceMultiple' },
    referenceMultipleList: {
        label: 'Links to records (any entity)',
        fieldType: 'multiple',
        itemsType: 'referenceMultiple',
    },
    asset: { label: 'File', fieldType: 'asset' },
    document: { label: 'Group', fieldType: 'document' },
    multiple: { label: 'List', fieldType: 'multiple' },
    keyValue: { label: 'Key-value', fieldType: 'keyValue' },
};

/** `items` of the enumeration field the dialog picks the kind with: choice key → label. */
export function addFieldChoiceItems(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, choice] of Object.entries(ADD_FIELD_CHOICES)) out[key] = choice.label;
    return out;
}

export type AddFieldDraft = NonNullable<ReturnType<typeof createNewSubField>>;

/**
 * The new field for a choice (see `createNewSubField`), or undefined for an unknown choice or a
 * type without a default shape. With `itemsType`, the list's items — created alongside as a field
 * of their own — take that type's default shape under the items' tempHid, and the list is optional
 * (an empty list is a valid value: a record need not link anything).
 */
export function createAddFieldDraft(choiceKey: string, bundle: string, taken: Set<string>): AddFieldDraft | undefined {
    const choice = Object.prototype.hasOwnProperty.call(ADD_FIELD_CHOICES, choiceKey)
        ? ADD_FIELD_CHOICES[choiceKey]
        : undefined;
    if (!choice) return undefined;
    const made = createNewSubField(choice.fieldType, bundle, taken);
    if (!made || !choice.itemsType || made.data.fieldType !== 'multiple') return made;

    const seedItems = getFieldDataEmpty(choice.itemsType, bundle);
    if (!seedItems) return undefined;
    const items = (made.data as IFieldMultiple).items as IField;
    const withSeededItems = withItems(made, { ...seedItems, _hid: items._hid, name: items.name, label: 'Record' } as IField);
    return { ...withSeededItems, data: { ...withSeededItems.data, optional: true } as IField };
}

/**
 * The draft under its final data key and label. A list's items are named after the list
 * (`<key>Item`): a field name is unique per bundle, so every list keeping the default item name
 * would refuse the second list of a bundle.
 */
export function nameAddFieldDraft(draft: AddFieldDraft, key: string, label?: string): AddFieldDraft {
    const data = { ...draft.data, name: key, ...(label ? { label } : {}) } as IField;
    const named = { ...draft, data };
    if (data.fieldType !== 'multiple') return named;
    const items = (data as IFieldMultiple).items as IField | undefined;
    if (!items || typeof items !== 'object') return named;
    return withItems(named, { ...items, name: `${key}Item` } as IField);
}

/** The draft with new list items, in the list and in the companion create of the items alike. */
function withItems(draft: AddFieldDraft, items: IField): AddFieldDraft {
    const itemsHid = String(items._hid);
    const extraChanges: DesignerChange[] = draft.extraChanges.map((change) => (
        change.op.kind === 'create' && change.op.tempHid === itemsHid
            ? { ...change, op: { ...change.op, data: items } }
            : change
    ));
    return { ...draft, data: { ...draft.data, items } as IField, extraChanges };
}
