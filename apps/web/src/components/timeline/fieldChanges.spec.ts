import { describe, it, expect } from 'vitest';
import type { IField, IFieldDocument, IFieldMultiple, ISchema } from 'herp-types';
import { splitFieldChange, resolveChangeField, compactChangeText, isDocumentValue, changeKind } from './fieldChanges';

// ── Fixtures ──────────────────────────────────────────────────────────

/** Common IField properties. Kept free of `defaultValue`, which the container
 *  field types narrow to their own shape. */
const base = (name: string, label: string) => ({
    _hid: `Field.${name}`,
    type: 'field' as const,
    bundle: 'Bundle.test',
    name,
    label,
});

const field = (name: string, fieldType: string, label: string): IField => ({ ...base(name, label), fieldType } as IField);

const positionItem: IFieldDocument = {
    ...base('position', 'Position'),
    fieldType: 'document',
    fields: {
        nr: field('nr', 'string', 'Nr'),
        amount: field('amount', 'number', 'Stk'),
    },
};

const orderSchema: ISchema = {
    name: field('name', 'string', 'Name'),
    positions: {
        ...base('positions', 'Artikel'),
        fieldType: 'multiple',
        items: positionItem,
    } as IFieldMultiple<IFieldDocument>,
    tags: {
        ...base('tags', 'Tags'),
        fieldType: 'multiple',
        items: field('tag', 'string', 'Tag'),
    } as IFieldMultiple,
};

const position = (nr: string, amount: number) => ({ nr, amount });
const asIs = (label: string) => label;

// ── Tests ─────────────────────────────────────────────────────────────

describe('splitFieldChange', () => {

    it('passes a leaf change through untouched', () => {
        const change = { path: 'name', before: 'old', after: 'new' };
        expect(splitFieldChange(change)).toEqual([change]);
    });

    it('reduces a changed list entry to the one changed leaf', () => {
        const changes = splitFieldChange({
            path: 'positions',
            before: [position('001', 10), position('002', 5)],
            after: [position('001', 11), position('002', 5)],
        });

        expect(changes).toEqual([{ path: 'positions.0.amount', before: 10, after: 11 }]);
    });

    it('reduces a changed sub-document to its changed leaf', () => {
        const changes = splitFieldChange({
            path: 'address',
            before: { street: 'Ring 1', city: 'Bonn' },
            after: { street: 'Ring 1', city: 'Köln' },
        });

        expect(changes).toEqual([{ path: 'address.city', before: 'Bonn', after: 'Köln' }]);
    });

    it('reports an inserted entry once, not every entry after it', () => {
        const changes = splitFieldChange({
            path: 'positions',
            before: [position('001', 10), position('002', 5)],
            after: [position('001', 10), position('003', 7), position('002', 5)],
        });

        expect(changes).toEqual([{ path: 'positions.1', after: position('003', 7) }]);
    });

    it('reports a removed entry once', () => {
        const changes = splitFieldChange({
            path: 'positions',
            before: [position('001', 10), position('002', 5), position('003', 7)],
            after: [position('001', 10), position('003', 7)],
        });

        expect(changes).toEqual([{ path: 'positions.1', before: position('002', 5) }]);
    });

    it('reports several changed leaves of the same entry separately', () => {
        const changes = splitFieldChange({
            path: 'positions',
            before: [position('001', 10)],
            after: [position('001a', 11)],
        });

        expect(changes).toEqual([
            { path: 'positions.0.nr', before: '001', after: '001a' },
            { path: 'positions.0.amount', before: 10, after: 11 },
        ]);
    });

    it('ignores system keys carried by stored values', () => {
        const changes = splitFieldChange({
            path: 'positions',
            before: [{ _hid: '', type: 'position', ...position('001', 10) }],
            after: [{ _hid: '', type: 'position', ...position('001', 11) }],
        });

        expect(changes).toEqual([{ path: 'positions.0.amount', before: 10, after: 11 }]);
    });

    it('keeps a scalar list as one change, so its widget renders the whole list', () => {
        const change = { path: 'tags', before: ['a', 'b'], after: ['a', 'c'] };
        expect(splitFieldChange(change)).toEqual([change]);
    });

    it('keeps a list of populated references as one change', () => {
        const change = {
            path: 'assignees',
            before: [{ _hid: 'User.1', realName: 'A' }],
            after: [{ _hid: 'User.2', realName: 'B' }],
        };
        expect(splitFieldChange(change)).toEqual([change]);
    });

    it('keeps a whole list that was set or cleared as one change', () => {
        const change = { path: 'positions', after: [position('001', 10)] };
        expect(splitFieldChange(change)).toEqual([change]);
    });
});

describe('resolveChangeField', () => {

    it('names a top-level field', () => {
        const { field: leaf, label } = resolveChangeField(orderSchema, 'name', asIs);
        expect(label).toBe('Name');
        expect(leaf?.name).toBe('name');
    });

    it('walks list entries and embedded documents down to the leaf', () => {
        const { field: leaf, label } = resolveChangeField(orderSchema, 'positions.0.amount', asIs);
        expect(label).toBe('Artikel → #1 → Stk');
        expect(leaf?.name).toBe('amount');
    });

    it('resolves a list entry itself to the item definition', () => {
        const { field: leaf, label } = resolveChangeField(orderSchema, 'positions.2', asIs);
        expect(label).toBe('Artikel → #3');
        expect(leaf?.fieldType).toBe('document');
    });

    it('falls back to the raw segment when the schema does not know it', () => {
        const { field: leaf, label } = resolveChangeField(orderSchema, 'legacy.field', asIs);
        expect(label).toBe('legacy → field');
        expect(leaf).toBeUndefined();
    });

    it('translates the schema labels', () => {
        const { label } = resolveChangeField(orderSchema, 'positions.0.amount', (key) => key === 'Stk' ? 'pcs' : key);
        expect(label).toBe('Artikel → #1 → pcs');
    });
});

describe('compactChangeText', () => {

    it('sums a document up in one line', () => {
        expect(compactChangeText({ _hid: '', nr: '001', amount: 10 })).toBe('001 10');
    });

    it('truncates a long list', () => {
        const entries = [position('1', 1), position('2', 2), position('3', 3), position('4', 4)];
        expect(compactChangeText(entries)).toBe('1 1 · 2 2 · 3 3 …');
    });
});

describe('isDocumentValue', () => {

    it('is true for a document and for a list of documents', () => {
        expect(isDocumentValue(position('001', 10))).toBe(true);
        expect(isDocumentValue([position('001', 10)])).toBe(true);
    });

    it('is false for scalars, scalar lists and populated references', () => {
        expect(isDocumentValue('001')).toBe(false);
        expect(isDocumentValue(['a', 'b'])).toBe(false);
        expect(isDocumentValue({ _hid: 'User.1', realName: 'A' })).toBe(false);
    });
});

describe('changeKind', () => {
    it('classifies set, cleared and changed by the sides present', () => {
        expect(changeKind({ path: 'name', after: 'a' })).toBe('set');
        expect(changeKind({ path: 'name', before: 'a' })).toBe('cleared');
        expect(changeKind({ path: 'name', before: 'a', after: 'b' })).toBe('changed');
    });

    it('marks a redacted change hidden: it carries neither side', () => {
        const change = { path: 'password', redacted: true };
        expect(changeKind(change)).toBe('hidden');
        expect(splitFieldChange(change)).toEqual([change]);
    });
});
