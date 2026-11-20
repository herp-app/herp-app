import FieldReferenceBackwards, { type IFieldReferenceBackwards } from './FieldReferenceBackwards.js';

/**
 * @file Tests of the referenceBackwards field configuration: the optional `reference.sort` order
 * of the looked-up records (validated, exposed, carried by the definition) and the settings
 * definition the field designer renders it from.
 */
describe('FieldReferenceBackwards', () => {
    const configuration = (reference: Partial<IFieldReferenceBackwards["reference"]> = {}): IFieldReferenceBackwards => ({
        type: "field",
        name: "steps",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "referenceBackwards",
        label: "Steps",
        reference: {
            type: "Content__manufacturing__step",
            field: "Field__reference.657b2407a7c3fb2008e1c2ff",
            fieldKey: "order",
            multiple: false,
            ...reference,
        },
    });

    it('takes a sort of field keys to 1 (ascending) or -1 (descending) and carries it in its definition', () => {
        const field = new FieldReferenceBackwards(configuration({ sort: { sequence: 1, "meta.rank": -1 } }));

        expect(field.sort).toEqual({ sequence: 1, "meta.rank": -1 });
        expect(field.getDefinition().reference.sort).toEqual({ sequence: 1, "meta.rank": -1 });
    });

    it('without a sort keeps the natural order and writes no sort key', () => {
        const field = new FieldReferenceBackwards(configuration());

        expect(field.sort).toBeUndefined();
        expect(Object.prototype.hasOwnProperty.call(field.getDefinition().reference, "sort")).toBe(false);
    });

    it('refuses a direction other than 1 / -1 and a key that is an operator', () => {
        expect(() => new FieldReferenceBackwards(configuration({ sort: { sequence: 2 } as unknown as Record<string, 1 | -1> }))).toThrow();
        expect(() => new FieldReferenceBackwards(configuration({ sort: { $where: 1 } }))).toThrow();
    });

    it('takes the directions as the text input of the designer sends them ("1" / "-1") and keeps numbers', () => {
        const field = new FieldReferenceBackwards(configuration({ sort: { sequence: "-1", name: "1" } as unknown as Record<string, 1 | -1> }));

        expect(field.sort).toEqual({ sequence: -1, name: 1 });
    });

    it('offers reference.sort in its settings definition as an optional key-value map, which the field designer renders', () => {
        const reference = FieldReferenceBackwards.schema.getDefinition().reference as { fields?: Record<string, { fieldType: string; optional?: boolean }> };

        expect(reference.fields?.sort.fieldType).toBe("keyValue");
        expect(reference.fields?.sort.optional).toBe(true);
    });
});
