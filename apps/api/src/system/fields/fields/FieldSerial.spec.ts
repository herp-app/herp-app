import { jest } from '@jest/globals';
import type { PreparedFieldValues } from '../../schemas/ISchema.js';
import type { IValues } from '../BaseCollection.js';
import type { IFieldSerial, IPreparedSerialContext } from './FieldSerial.js';
import type { ICounterDraw } from '../../counters/CounterService.js';

/**
 * @file Tests of the serial field: generation only for a write (the preparation pass draws the
 * counter numbers), context expressions over the record, and serials inside containers.
 */

// Counter draws go through CounterService (lazily imported by counterDraws) — mocked so every
// draw returns 13 and the tests can see whether a number was drawn at all.
const next = jest.fn<(name: string) => Promise<ICounterDraw>>();

jest.unstable_mockModule('../../counters/CounterService.js', () => ({
    default: { getInstance: () => ({ next }) },
}));

// FieldSerial loads referenced records lazily through ContentService when a
// format reads the record via {{context(record:…)}} — mocked so the reference
// tests stay unit tests (same pattern as FieldDynamicDocumentValues.spec).
const getByHerpId = jest.fn<(id: unknown) => Promise<unknown>>();

jest.unstable_mockModule('../../content/ContentService.js', () => ({
    default: { getInstance: () => ({ getByHerpId }) },
}));

const { default: FieldSerial } = await import('./FieldSerial.js');
const { ValidationMode } = await import('../../schemas/ISchema.js');
const { default: NotFoundError } = await import('../../systemLogMessages/NotFoundError.js');
// Schema pulls the whole field registry — imported AFTER the mock so container
// tests (multiple/keyValue around a serial) run against the mocked loads.
const { default: Schema } = await import('../../schemas/Schema.js');

describe('FieldSerial Tests', () => {
    jest.useFakeTimers({now: new Date('2020-02-14T14:10:00Z')});

    const fieldConfiguration: IFieldSerial = {
        type: "field",
        name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: 'serial',
        label: 'Test Field',
        description: 'My custom description of this field',
        optional: false,
        format: '100-{{date(MM)}}-{{index(articleNumber)}}',
    };

    beforeEach(() => {
        getByHerpId.mockReset();
        next.mockReset();
        next.mockImplementation(async (name: string) => ({ name, value: 13, periodKey: null }));
    });

    /** Runs the field like a write path does: `prepare` with allocateCounters first, then `validate`. */
    async function generateFor(field: InstanceType<typeof FieldSerial>, values: IValues = {}, options: Partial<Parameters<InstanceType<typeof FieldSerial>['validate']>[0]> = {}) {
        const result = await field.prepare({ values, path: field.path, allocateCounters: true });
        const prepared: PreparedFieldValues = new Map();
        if (result !== undefined) prepared.set(field.path.join('/'), result);
        return field.validate({ validationMode: ValidationMode.create, ...options, prepared });
    }

    it('should validate data', async () => {
        const field = new FieldSerial(fieldConfiguration);
        field.setPath(['test']);
        const valid = await generateFor(field);

        expect(valid).toBe('100-02-13');
        expect(next).toHaveBeenCalledWith('articleNumber');
    });

    it('generates nothing without a write\'s preparation pass — a read draws no number', async () => {
        const field = new FieldSerial(fieldConfiguration);
        field.setPath(['test']);

        expect(field.validate({validationMode: ValidationMode.saveRead})).toBeUndefined();
        expect(field.validate({validationMode: ValidationMode.create})).toBeUndefined();
        expect(await field.prepare({ values: {}, path: field.path })).toBeUndefined();
        expect(next).not.toHaveBeenCalled();
    });

    it('draws one number per counter, also when the format uses it twice', async () => {
        const field = new FieldSerial({ ...fieldConfiguration, format: '{{index(articleNumber)}}/{{index(articleNumber;3)}}' });
        field.setPath(['test']);

        expect(await generateFor(field)).toBe('13/013');
        expect(next).toHaveBeenCalledTimes(1);
    });

    it('hands the draws to the preparation result, so a failed write can give them back', async () => {
        const field = new FieldSerial(fieldConfiguration);
        field.setPath(['test']);

        const result = await field.prepare({ values: {}, path: field.path, allocateCounters: true }) as IPreparedSerialContext;

        expect(result.indices).toEqual({ articleNumber: 13 });
        expect(result.counterDraws).toEqual([{ name: 'articleNumber', value: 13, periodKey: null }]);
    });

    it('should validate optional data', async () => {
        const field = new FieldSerial({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid).toBeUndefined();
    });

    it('draws generated secrets from Web Crypto, never from Math.random', async () => {
        const randomSpy = jest.spyOn(Math, 'random');
        const cryptoSpy = jest.spyOn(globalThis.crypto, 'getRandomValues');
        const field = new FieldSerial({
            ...fieldConfiguration,
            format: '{{generate(32;abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ123456789$%&/?!)}}',
        });
        field.setPath(['test']);
        const secret = await generateFor(field);

        expect(String(secret)).toMatch(/^[a-zA-Z1-9$%&/?!]{32}$/);
        expect(cryptoSpy).toHaveBeenCalled();
        expect(randomSpy).not.toHaveBeenCalled();
        randomSpy.mockRestore();
        cryptoSpy.mockRestore();
    });

    it('required field should be optional on update', async () => {
        const field = new FieldSerial(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, '100-02-22');

        expect(valid).toBe('100-02-22');
    });

    it('should set default value', async () => {
        const field = new FieldSerial({
            ...fieldConfiguration,
            optional: true,
            defaultValue: '100-01-1',
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid).toBe('100-01-1');
    });

    it('should throw error on invalid data', async () => {
        const field = new FieldSerial(fieldConfiguration);

        const data = 23;

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, data);
        }).toThrow();
    });

    it('should not throw error on empty data', async () => {
        const field = new FieldSerial(fieldConfiguration);

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create});
        }).not.toThrow();
    });

    it('should protect the fields value on update', async () => {
        const field = new FieldSerial(fieldConfiguration);

        const value1 = field.validate({validationMode: ValidationMode.create}, '100-02-22', '100-02-11');
        expect(value1).toEqual('100-02-22');

        const protectedField = field.protect();

        const value2 = protectedField.validate({validationMode: ValidationMode.update}, '100-02-33', '100-02-12');
        expect(value2).toEqual('100-02-12');
    });

    it('should take initial value of a protected field', async () => {
        const field = new FieldSerial(fieldConfiguration);
        field.protect();
        const value2 = field.validate({validationMode: ValidationMode.create}, '100-02-22');
        expect(value2).toEqual('100-02-22');
    });

    it('generate Index with parent item', async () => {
        const field = new FieldSerial({ ...fieldConfiguration, format: '{{parentIndex(3)}}' });
        field.setPath(['document', '2', 'serialField']);
        const value = await generateFor(field);

        expect(value).toBe('003');
    });

    it('generate Index with parent item but not valid', async () => {
        const field = new FieldSerial({ ...fieldConfiguration, format: '{{parentIndex(3)}}' });
        field.setPath(['serialField']);
        const value = await generateFor(field);

        expect(value).toBe('001');
    });


    it("should validate forbidden field as undefined", async () => {
        const field = new FieldSerial({ ...fieldConfiguration, format: '{{parentIndex(3)}}' });
        field.forbid();

        const valid = field.validate({validationMode: ValidationMode.create}, '100-02-22');

        expect(valid).toBeUndefined();
    });


    it("forbidden field on update should return old value", async () => {
        const field = new FieldSerial({ ...fieldConfiguration, format: '{{parentIndex(3)}}' });
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, '100-03-22', '100-02-22');

        expect(valid.toString()).toBe('100-02-22');
    });


    describe('context expressions in the format', () => {
        const PRODUCT_HID = 'Content__masterdata__product.6124a5058788c5b5028d3391';
        const PRODUCT_TYPE_HID = 'Content__masterdata__productType.6124a5058788c5b5028d3392';

        /** Runs the field like a write path does: `prepare` first, then `validate`. */
        async function generate(field: InstanceType<typeof FieldSerial>, values: IValues) {
            const result = await field.prepare({ values, allocateCounters: true }) as IPreparedSerialContext | undefined;
            const prepared: PreparedFieldValues = new Map();
            if (result !== undefined) prepared.set(field.path.join('/'), result);
            return field.validate({ validationMode: ValidationMode.create, prepared });
        }

        function makeField(format: string) {
            const field = new FieldSerial({ ...fieldConfiguration, name: 'sku', format });
            field.setPath(['sku']);
            return field;
        }


        it('resolves context from the record\'s own values', async () => {
            const field = makeField('{{context(record:/code)}}-{{index(productSku)}}');

            const value = await generate(field, { code: 'TSH' });

            expect(value).toBe('TSH-13');
            expect(getByHerpId).not.toHaveBeenCalled();
        });


        it('resolves context through references by loading the referenced records', async () => {
            getByHerpId.mockImplementation(async (id: unknown) => {
                const hid = String(id);
                if (hid === PRODUCT_HID) return { values: { productType: PRODUCT_TYPE_HID } };
                if (hid === PRODUCT_TYPE_HID) return { values: { code: 'TSH' } };
                return undefined;
            });
            const field = makeField('{{context(record:/product.productType.code)}}-{{index(productSku)}}');

            const value = await generate(field, { product: PRODUCT_HID });

            expect(value).toBe('TSH-13');
            expect(getByHerpId).toHaveBeenCalledTimes(2);
        });


        it('fails the create when the context path cannot be resolved, naming the path', async () => {
            const field = makeField('{{context(record:/product.productType.code)}}-{{index(productSku)}}');

            // the reference is empty — nothing to resolve through
            await expect(generate(field, {})).rejects.toThrow(/record:\/product\.productType\.code/);
            expect(getByHerpId).not.toHaveBeenCalled();
            // a create that fails on its context draws no number
            expect(next).not.toHaveBeenCalled();
        });


        it('fails the create when the referenced record misses the field', async () => {
            getByHerpId.mockResolvedValue({ values: { name: 'no code here' } });
            const field = makeField('{{context(record:/product.code)}}-{{index(productSku)}}');

            await expect(generate(field, { product: PRODUCT_HID })).rejects.toThrow(/record:\/product\.code/);
        });


        it('honors an authored fallback value instead of failing', async () => {
            const field = makeField('{{context(record:/code;defaultValue:XX)}}-{{index(productSku)}}');

            const value = await generate(field, {});

            expect(value).toBe('XX-13');
        });


        it('never regenerates on update even with a resolvable context', async () => {
            const field = makeField('{{context(record:/code)}}-{{index(productSku)}}');

            const value = field.validate(
                { validationMode: ValidationMode.update },
                undefined,
                'TSH-13',
            );

            expect(value).toBe('TSH-13');
        });


        it('skips the preparation pass when a value is supplied', async () => {
            const field = makeField('{{context(record:/product.code)}}-{{index(productSku)}}');

            expect(await field.prepare({ values: { sku: 'TSH-13', product: PRODUCT_HID }, allocateCounters: true })).toBeUndefined();
            expect(getByHerpId).not.toHaveBeenCalled();
            expect(next).not.toHaveBeenCalled();
        });


        it('prepares formats without context expressions only for writes', async () => {
            const field = makeField('100-{{date(MM)}}-{{index(articleNumber)}}');

            expect(await field.prepare({ values: { code: 'TSH' } })).toBeUndefined();
            expect(await field.prepare({ values: { code: 'TSH' }, allocateCounters: true }))
                .toEqual({ values: {}, indices: { articleNumber: 13 }, counterDraws: [{ name: 'articleNumber', value: 13, periodKey: null }] });
            expect(getByHerpId).not.toHaveBeenCalled();
        });


        it('rethrows infrastructure failures from reference loads instead of masking them as empty', async () => {
            getByHerpId.mockRejectedValue(new Error('database unreachable'));
            const field = makeField('{{context(record:/product.code)}}-{{index(productSku)}}');

            await expect(field.prepare({ values: { product: PRODUCT_HID }, allocateCounters: true })).rejects.toThrow('database unreachable');
        });


        it('treats a genuinely missing record as an empty reference, failing the create with the path', async () => {
            getByHerpId.mockRejectedValue(new NotFoundError({ message: 'no content found' }));
            const field = makeField('{{context(record:/product.code)}}-{{index(productSku)}}');

            await expect(generate(field, { product: PRODUCT_HID })).rejects.toThrow(/record:\/product\.code/);
        });


        it('loads a record shared by several context paths only once', async () => {
            getByHerpId.mockResolvedValue({ values: { code: 'TSH', name: 'Shirt' } });
            const field = makeField('{{context(record:/product.code)}}-{{context(record:/product.name)}}-{{index(productSku)}}');

            const value = await generate(field, { product: PRODUCT_HID });

            expect(value).toBe('TSH-Shirt-13');
            expect(getByHerpId).toHaveBeenCalledTimes(1);
        });


        it('does not mistake a dotted plain value for a reference', async () => {
            const field = makeField('{{context(record:/version.major)}}-{{index(productSku)}}');

            await expect(generate(field, { version: '1.2.3' })).rejects.toThrow(/record:\/version\.major/);
            expect(getByHerpId).not.toHaveBeenCalled();
        });


        it('honors a count transform over an absent value as an honest 0', async () => {
            const field = makeField('{{context(record:/tags;;count)}}-{{index(productSku)}}');

            const value = await generate(field, {});

            expect(value).toBe('0-13');
        });


        it('accepts an empty string that resolved from a real value', async () => {
            const field = makeField('A{{context(record:/code)}}-{{index(productSku)}}');

            const value = await generate(field, { code: '' });

            expect(value).toBe('A-13');
        });


        it('surfaces an authored error: fallback with its own message', async () => {
            const field = makeField('{{context(record:/code;error:Code is required for the serial)}}-{{index(productSku)}}');

            await expect(generate(field, {})).rejects.toThrow('Code is required for the serial');
        });


        it('resolves each context path exactly once per generation', async () => {
            const resolvePath = jest.fn<(contextKey: string, path: string) => unknown>().mockReturnValue('WF');
            const field = makeField('{{context(flow:/step)}}-{{context(flow:/step)}}-{{index(productSku)}}');

            const value = await generateFor(field, {}, { resolverContext: { resolvePath } });

            expect(value).toBe('WF-WF-13');
            expect(resolvePath).toHaveBeenCalledTimes(1);
        });
    });


    describe('serial fields inside containers', () => {
        const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
        const PRODUCT_HID = 'Content__masterdata__product.6124a5058788c5b5028d3391';
        const PRODUCT_TYPE_HID = 'Content__masterdata__productType.6124a5058788c5b5028d3392';


        it('resolves a record: context path per entry inside a multiple of documents', async () => {
            getByHerpId.mockImplementation(async (id: unknown) => {
                const hid = String(id);
                if (hid === PRODUCT_HID) return { values: { code: 'TSH' } };
                if (hid === PRODUCT_TYPE_HID) return { values: { code: 'MUG' } };
                throw new Error(`unexpected load: ${hid}`);
            });

            const schema = new Schema('SerialContainerTest', { generateHid: false }).load({
                positions: {
                    type: 'field', name: 'positions', bundle: BUNDLE, fieldType: 'multiple', label: 'Positions',
                    items: {
                        type: 'field', name: 'position', bundle: BUNDLE, fieldType: 'document', label: 'Position',
                        fields: {
                            ref: { type: 'field', name: 'ref', bundle: BUNDLE, fieldType: 'string', label: 'Ref' },
                            sku: { ...fieldConfiguration, name: 'sku', format: '{{context(record:/ref.code)}}-{{index(productSku)}}' },
                        },
                    },
                },
            } as unknown as Parameters<InstanceType<typeof Schema>['load']>[0]);

            const values: IValues = { positions: [{ ref: PRODUCT_HID }, { ref: PRODUCT_TYPE_HID }] };
            const prepared = await schema.prepare(values, undefined, { allocateCounters: true });
            const built = schema.build(values, undefined, { validationMode: ValidationMode.create, prepared });

            expect(built.values.positions).toEqual([
                { ref: PRODUCT_HID, sku: 'TSH-13' },
                { ref: PRODUCT_TYPE_HID, sku: 'MUG-13' },
            ]);
        });


        it('gates each keyValue entry on its own value, not the path stamped by a previous run', async () => {
            const schema = new Schema('SerialKeyValueTest', { generateHid: false }).load({
                tags: {
                    type: 'field', name: 'tags', bundle: BUNDLE, fieldType: 'keyValue', label: 'Tags',
                    items: { ...fieldConfiguration, name: 'tag', format: '{{context(record:/a)}}-{{index(productSku)}}' },
                },
            } as unknown as Parameters<InstanceType<typeof Schema>['load']>[0]);

            // A previous write stamps the SHARED items instance with ITS entry key…
            schema.build({ tags: { a: 'A-1' } }, undefined, { validationMode: ValidationMode.create });

            // …the next record still has to gate entry "b" on entry "b" (which is
            // empty and generates), not on the stamped key "a" (which has a value).
            const values: IValues = { tags: { a: 'EXISTING', b: undefined } };
            const prepared = await schema.prepare(values, undefined, { allocateCounters: true });
            const built = schema.build(values, undefined, { validationMode: ValidationMode.create, prepared });

            expect(built.values.tags).toEqual({ a: 'EXISTING', b: 'EXISTING-13' });
        });
    });
});
