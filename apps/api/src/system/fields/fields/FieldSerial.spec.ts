import { jest } from '@jest/globals';
import type { PreparedFieldValues, RecordReader } from '../../schemas/ISchema.js';
import type { IValues } from '../BaseCollection.js';
import type { IField } from '../Field.js';
import type { IFieldSerial, IPreparedSerialContext } from './FieldSerial.js';
import type { ICounterDraw } from '../../counters/CounterService.js';

/**
 * @file Tests of the serial field: generation only for a write (the preparation pass draws the
 * counter numbers), context expressions over the record, and serials inside containers. A record
 * context path follows only references, at the hid the field stores (its declared type with the
 * given id), never a hid-shaped value of another field or a backwards value, and reads every record
 * it reaches as the writer reads it (`readRecord`). On a record that already exists
 * (`existingRecord`), a serial whose path reaches what that read withholds stays missing: no number
 * is drawn, no fallback stands in, and the write is not refused for it. A path never reads a
 * credential (a sensitive field or a secret). A sensitive serial is a credential itself. It is made
 * only when the record is created, never by a later write. A counter with a scope draws from the
 * counter of the record's scope values (one per product), a missing scope value fails the create,
 * and a scope that cannot pick a counter is refused in the configuration.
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
        if (result !== undefined) { prepared.set(field.path.join('/'), result); }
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
        /** A record of another type carrying the product's id. */
        const SECRET_HID = 'Content__masterdata__secret.6124a5058788c5b5028d3391';
        const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

        const definition = (name: string, fieldType: string, extra: Record<string, unknown> = {}): IField =>
            ({ type: 'field', bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra });
        /** The fields of the record being written. */
        const RECORD_FIELDS: Record<string, IField> = {
            product: definition('product', 'reference', { reference: { type: 'Content__masterdata__product' } }),
            code: definition('code', 'string'),
            version: definition('version', 'string'),
            text: definition('text', 'string'),
            back: definition('back', 'referenceBackwards', { reference: { type: 'Content__masterdata__product', field: 'Field__reference.6aea5f6ab774621a45ad33aa', fieldKey: 'holder' } }),
            pin: definition('pin', 'string', { sensitive: true }),
            credentials: definition('credentials', 'document', { fields: { token: definition('token', 'secret') } }),
        };
        const recordFieldOf = (name: string): IField | undefined => RECORD_FIELDS[name];
        /** A product as ContentService loads it: its values and its schema, whose productType is a reference. */
        const loadedProduct = (values: IValues) => ({
            values,
            schema: new Schema('Content__masterdata__product', { generateHid: false }).load({
                productType: { ...definition('productType', 'reference', { reference: { type: 'Content__masterdata__productType' } }) },
                code: { ...definition('code', 'string') },
                name: { ...definition('name', 'string') },
            } as unknown as Parameters<InstanceType<typeof Schema>['load']>[0]),
        });

        /** Runs the field like a write path does: `prepare` first, then `validate`. */
        async function generate(field: InstanceType<typeof FieldSerial>, values: IValues, readRecord?: RecordReader) {
            const result = await field.prepare({ values, allocateCounters: true, fieldOf: recordFieldOf, readRecord }) as IPreparedSerialContext | undefined;
            const prepared: PreparedFieldValues = new Map();
            if (result !== undefined) { prepared.set(field.path.join('/'), result); }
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
                if (hid === PRODUCT_HID) { return loadedProduct({ productType: PRODUCT_TYPE_HID }); }
                if (hid === PRODUCT_TYPE_HID) { return { values: { code: 'TSH' } }; }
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


        it('never copies a credential: a sensitive field or a secret inside a document resolves to nothing', async () => {
            await expect(generate(makeField('{{context(record:/pin)}}-{{index(productSku)}}'), { pin: '4711' }))
                .rejects.toThrow(/record:\/pin/);
            const nested = generate(makeField('{{context(record:/credentials.token.value)}}-{{index(productSku)}}'),
                { credentials: { token: { $secret: 'set', value: 'PLAIN-XYZ' } } });
            await expect(nested).rejects.toThrow(/record:\/credentials\.token\.value/);
            await expect(nested).rejects.not.toThrow(/PLAIN-XYZ/);
            // An authored fallback stands in, as for any value the record lacks.
            expect(await generate(makeField('{{context(record:/pin;defaultValue:NONE)}}-{{index(productSku)}}'), { pin: '4711' })).toBe('NONE-13');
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

            await expect(field.prepare({ values: { product: PRODUCT_HID }, allocateCounters: true, fieldOf: recordFieldOf })).rejects.toThrow('database unreachable');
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


        it('follows a reference at the hid it stores: a hid of another type reads the declared type', async () => {
            getByHerpId.mockImplementation(async (id: unknown) => {
                const hid = String(id);
                if (hid === PRODUCT_HID) { return { values: { code: 'TSH' } }; }
                if (hid === SECRET_HID) { return { values: { code: 'SECRET' } }; }
                return undefined;
            });
            const field = makeField('{{context(record:/product.code)}}-{{index(productSku)}}');

            expect(await generate(field, { product: SECRET_HID })).toBe('TSH-13');
            expect(getByHerpId.mock.calls.map(([id]) => String(id))).toEqual([PRODUCT_HID]);
        });


        it('follows only references: a hid in a field that is no reference is data', async () => {
            getByHerpId.mockResolvedValue({ values: { code: 'TSH' } });
            const field = makeField('{{context(record:/text.code;defaultValue:NONE)}}-{{index(productSku)}}');

            expect(await generate(field, { text: PRODUCT_HID })).toBe('NONE-13');
            expect(getByHerpId).not.toHaveBeenCalled();
        });


        it('does not follow a backwards value: the record stores none', async () => {
            getByHerpId.mockResolvedValue({ values: { code: 'TSH' } });
            const field = makeField('{{context(record:/back.code;defaultValue:NONE)}}-{{index(productSku)}}');

            expect(await generate(field, { back: PRODUCT_HID })).toBe('NONE-13');
            expect(getByHerpId).not.toHaveBeenCalled();
        });


        it('follows no reference without the fields of its level (a direct call outside Schema.prepare)', async () => {
            getByHerpId.mockResolvedValue({ values: { code: 'TSH' } });
            const field = makeField('{{context(record:/product.code;defaultValue:NONE)}}-{{context(record:/code)}}-{{index(productSku)}}');

            const result = await field.prepare({ values: { product: PRODUCT_HID, code: 'OWN' }, allocateCounters: true }) as IPreparedSerialContext;

            expect(result.values).toEqual({ 'record:/code': 'OWN' });
            expect(getByHerpId).not.toHaveBeenCalled();
        });


        it('reads a referenced record as the writer reads it: one they may not read is not read', async () => {
            getByHerpId.mockResolvedValue({ values: { code: 'TSH' } });
            const readRecord = jest.fn<RecordReader>().mockReturnValue(undefined);
            const field = makeField('{{context(record:/product.code)}}-{{index(productSku)}}');

            await expect(generate(field, { product: PRODUCT_HID }, readRecord)).rejects.toThrow(/record:\/product\.code/);
            expect(readRecord).toHaveBeenCalledWith(PRODUCT_HID, { code: 'TSH' });
            expect(next).not.toHaveBeenCalled();

            const fallback = makeField('{{context(record:/product.code;defaultValue:ART)}}-{{index(productSku)}}');
            expect(await generate(fallback, { product: PRODUCT_HID }, readRecord)).toBe('ART-13');
        });


        it('reads only the fields the writer may read', async () => {
            getByHerpId.mockResolvedValue({ values: { code: 'TSH', name: 'Shirt' } });
            const readRecord: RecordReader = (_hid, values) => ({ name: values.name });
            const field = makeField('{{context(record:/product.code;defaultValue:X)}}-{{context(record:/product.name)}}-{{index(productSku)}}');

            expect(await generate(field, { product: PRODUCT_HID }, readRecord)).toBe('X-Shirt-13');
        });


        it('judges every hop: a readable product does not open a type the writer may not read', async () => {
            getByHerpId.mockImplementation(async (id: unknown) => {
                const hid = String(id);
                if (hid === PRODUCT_HID) { return loadedProduct({ productType: PRODUCT_TYPE_HID, name: 'Shirt' }); }
                if (hid === PRODUCT_TYPE_HID) { return { values: { code: 'HIDDEN' } }; }
                return undefined;
            });
            const readRecord: RecordReader = (hid, values) => hid === PRODUCT_TYPE_HID ? undefined : values;
            const field = makeField('{{context(record:/product.productType.code;defaultValue:)}}{{context(record:/product.name)}}-{{index(productSku)}}');

            expect(await generate(field, { product: PRODUCT_HID }, readRecord)).toBe('Shirt-13');
            expect(await generate(field, { product: PRODUCT_HID })).toBe('HIDDENShirt-13');
        });


        describe('on a record that already exists (an update, a delete, a kanban move)', () => {
            /** The pass of a write to a stored record, then the create-mode rebuild ContentService.update runs. */
            async function writeExisting(field: InstanceType<typeof FieldSerial>, values: IValues, readRecord?: RecordReader) {
                const result = await field.prepare({ values, allocateCounters: true, fieldOf: recordFieldOf, readRecord, existingRecord: true }) as IPreparedSerialContext | undefined;
                const prepared: PreparedFieldValues = new Map();
                if (result !== undefined) { prepared.set(field.path.join('/'), result); }
                return { result, value: field.validate({ validationMode: ValidationMode.create, prepared }) };
            }
            const formats = [
                '{{context(record:/product.code)}}-{{index(productSku)}}',
                '{{context(record:/product.code;defaultValue:ART)}}-{{index(productSku)}}',
            ];

            it('leaves the serial missing when the writer may not read the record its path reaches, with or without a fallback', async () => {
                getByHerpId.mockResolvedValue({ values: { code: 'TSH' } });
                const nobody = jest.fn<RecordReader>().mockReturnValue(undefined);

                for (const format of formats) {
                    expect(await writeExisting(makeField(format), { product: PRODUCT_HID }, nobody)).toEqual({ result: undefined, value: undefined });
                }
                expect(nobody).toHaveBeenCalledWith(PRODUCT_HID, { code: 'TSH' });
                expect(next).not.toHaveBeenCalled();

                // Control: a writer who reads it generates the full serial.
                expect((await writeExisting(makeField(formats[0]), { product: PRODUCT_HID }, (_hid, values) => values)).value).toBe('TSH-13');
            });

            it('leaves the serial missing when the writer\'s roles hide the value its path reads, also below the record\'s root', async () => {
                getByHerpId.mockResolvedValue({ values: { code: 'TSH', name: 'Shirt', address: { city: 'Ulm', zip: '89073' } } });
                const masked: RecordReader = (_hid, values) => ({ name: values.name, address: { city: (values.address as IValues).city } });

                for (const format of [...formats, '{{context(record:/product.address.zip;defaultValue:0)}}-{{context(record:/product.name)}}-{{index(productSku)}}']) {
                    expect(await writeExisting(makeField(format), { product: PRODUCT_HID }, masked)).toEqual({ result: undefined, value: undefined });
                }
                expect(next).not.toHaveBeenCalled();

                // What the writer reads still generates.
                expect((await writeExisting(makeField('{{context(record:/product.address.city)}}-{{context(record:/product.name)}}-{{index(productSku)}}'), { product: PRODUCT_HID }, masked)).value).toBe('Ulm-Shirt-13');
            });

            it('judges every hop: a readable product whose type the writer may not read leaves the serial missing', async () => {
                getByHerpId.mockImplementation(async (id: unknown) => {
                    const hid = String(id);
                    if (hid === PRODUCT_HID) { return loadedProduct({ productType: PRODUCT_TYPE_HID, name: 'Shirt' }); }
                    if (hid === PRODUCT_TYPE_HID) { return { values: { code: 'HIDDEN' } }; }
                    return undefined;
                });
                const readRecord: RecordReader = (hid, values) => hid === PRODUCT_TYPE_HID ? undefined : values;
                const field = makeField('{{context(record:/product.productType.code;defaultValue:)}}{{context(record:/product.name)}}-{{index(productSku)}}');

                expect(await writeExisting(field, { product: PRODUCT_HID }, readRecord)).toEqual({ result: undefined, value: undefined });
                expect(next).not.toHaveBeenCalled();
                expect((await writeExisting(field, { product: PRODUCT_HID })).value).toBe('HIDDENShirt-13');
            });

            it('keeps the create rule when nothing is withheld: an empty reference, a missing record, a value the record lacks', async () => {
                const everyone: RecordReader = (_hid, values) => values;
                const strict = makeField(formats[0]);

                await expect(writeExisting(strict, {}, everyone)).rejects.toThrow(/record:\/product\.code/);
                getByHerpId.mockRejectedValue(new NotFoundError({ message: 'no content found' }));
                await expect(writeExisting(strict, { product: PRODUCT_HID }, everyone)).rejects.toThrow(/record:\/product\.code/);
                getByHerpId.mockReset();
                getByHerpId.mockResolvedValue({ values: { name: 'no code here' } });
                await expect(writeExisting(strict, { product: PRODUCT_HID }, (_hid, values) => ({ name: values.name }))).rejects.toThrow(/record:\/product\.code/);
                expect(next).not.toHaveBeenCalled();

                expect((await writeExisting(makeField(formats[1]), { product: PRODUCT_HID }, everyone)).value).toBe('ART-13');
            });
        });


        it('follows a loaded record\'s reference at the hid its own field stores', async () => {
            getByHerpId.mockImplementation(async (id: unknown) => {
                const hid = String(id);
                // The product names its type by a hid of another type (stored before any check).
                if (hid === PRODUCT_HID) { return loadedProduct({ productType: SECRET_HID }); }
                if (hid === 'Content__masterdata__productType.6124a5058788c5b5028d3391') { return { values: { code: 'TYPE' } }; }
                if (hid === SECRET_HID) { return { values: { code: 'SECRET' } }; }
                return undefined;
            });
            const field = makeField('{{context(record:/product.productType.code)}}-{{index(productSku)}}');

            expect(await generate(field, { product: PRODUCT_HID })).toBe('TYPE-13');
        });


        it('resolves each context path exactly once per generation', async () => {
            const resolvePath = jest.fn<(contextKey: string, path: string) => unknown>().mockReturnValue('WF');
            const field = makeField('{{context(flow:/step)}}-{{context(flow:/step)}}-{{index(productSku)}}');

            const value = await generateFor(field, {}, { resolverContext: { resolvePath } });

            expect(value).toBe('WF-WF-13');
            expect(resolvePath).toHaveBeenCalledTimes(1);
        });

        describe('a counter with a scope', () => {
            /** The his variant format: one running number per Herp-Artikel (type code + product code). */
            const SCOPED_FORMAT = '{{context(record:/product.productType.code;defaultValue:)}}{{context(record:/product.code;defaultValue:X)}}'
                + '{{index(productSku;4;scope:record:/product.productType.code,record:/product.code)}}';
            const OTHER_PRODUCT_HID = 'Content__masterdata__product.6124a5058788c5b5028d3399';
            const OTHER_TYPE_HID = 'Content__masterdata__productType.6124a5058788c5b5028d3398';

            beforeEach(() => {
                getByHerpId.mockImplementation(async (id: unknown) => {
                    const hid = String(id);
                    if (hid === PRODUCT_HID) { return loadedProduct({ productType: PRODUCT_TYPE_HID, code: '00' }); }
                    if (hid === PRODUCT_TYPE_HID) { return { values: { code: '10' } }; }
                    if (hid === OTHER_PRODUCT_HID) { return loadedProduct({ productType: OTHER_TYPE_HID, code: '12' }); }
                    if (hid === OTHER_TYPE_HID) { return { values: { code: '20' } }; }
                    return undefined;
                });
            });

            it('draws each product from its own counter', async () => {
                expect(await generate(makeField(SCOPED_FORMAT), { product: PRODUCT_HID })).toBe('10000013');
                expect(await generate(makeField(SCOPED_FORMAT), { product: OTHER_PRODUCT_HID })).toBe('20120013');

                expect(next.mock.calls.map(([name]) => name)).toEqual(['productSku:10:00', 'productSku:20:12']);
            });

            it('keys the drawn value by the scoped draw key, apart from the bare counter', async () => {
                const field = makeField(`${SCOPED_FORMAT}-{{index(other;2)}}`);
                const result = await field.prepare({ values: { product: PRODUCT_HID }, allocateCounters: true, fieldOf: recordFieldOf }) as IPreparedSerialContext;

                expect(result.indices).toEqual({ 'productSku;scope:record:/product.productType.code,record:/product.code': 13, other: 13 });
                expect(result.counterDraws.map((draw) => draw.name)).toEqual(['productSku:10:00', 'other']);
            });

            it('takes the printed default for a missing scope value: a product without type counts under its code alone', async () => {
                getByHerpId.mockResolvedValue(loadedProduct({ code: '9900' }));

                expect(await generate(makeField(SCOPED_FORMAT), { product: PRODUCT_HID })).toBe('99000013');
                expect(next).toHaveBeenCalledWith('productSku::9900');
            });

            it('fails the create when a scope value is missing, and draws nothing', async () => {
                const field = makeField('V-{{index(productSku;4;scope:record:/product.code)}}');

                await expect(generate(field, {})).rejects.toThrow(/scope.*record:\/product\.code/);
                await expect(generate(field, { product: PRODUCT_HID }, () => undefined)).rejects.toThrow(/scope/);
                expect(next).not.toHaveBeenCalled();
            });

            it('is refused in the configuration when it cannot pick a counter', () => {
                for (const format of [
                    '{{index(productSku;4;scope:formValues:/code)}}',
                    '{{index(productSku;4;record:/code)}}',
                    '{{index(product:Sku;4)}}',
                    '{{index(productSku;4)}}{{index(productSku;4;scope:record:/code)}}',
                ]) {
                    expect(() => makeField(format)).toThrow();
                }
                expect(() => makeField(SCOPED_FORMAT)).not.toThrow();
            });
        });
    });


    describe('serial fields inside containers', () => {
        const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
        const PRODUCT_HID = 'Content__masterdata__product.6124a5058788c5b5028d3391';
        const SECOND_PRODUCT_HID = 'Content__masterdata__product.6124a5058788c5b5028d3392';


        /** A list of positions, each a document with a reference `ref`, a string `note` and a serial over both. */
        function positionsSchema(format: string) {
            return new Schema('SerialContainerTest', { generateHid: false }).load({
                positions: {
                    type: 'field', name: 'positions', bundle: BUNDLE, fieldType: 'multiple', label: 'Positions',
                    items: {
                        type: 'field', name: 'position', bundle: BUNDLE, fieldType: 'document', label: 'Position',
                        fields: {
                            ref: { type: 'field', name: 'ref', bundle: BUNDLE, fieldType: 'reference', label: 'Ref', optional: true, reference: { type: 'Content__masterdata__product' } },
                            note: { type: 'field', name: 'note', bundle: BUNDLE, fieldType: 'string', label: 'Note', optional: true },
                            sku: { ...fieldConfiguration, name: 'sku', format },
                        },
                    },
                },
            } as unknown as Parameters<InstanceType<typeof Schema>['load']>[0]);
        }


        it('resolves a record: context path per entry inside a multiple of documents', async () => {
            getByHerpId.mockImplementation(async (id: unknown) => {
                const hid = String(id);
                if (hid === PRODUCT_HID) { return { values: { code: 'TSH' } }; }
                if (hid === SECOND_PRODUCT_HID) { return { values: { code: 'MUG' } }; }
                throw new Error(`unexpected load: ${hid}`);
            });

            const schema = positionsSchema('{{context(record:/ref.code)}}-{{index(productSku)}}');
            const values: IValues = { positions: [{ ref: PRODUCT_HID }, { ref: SECOND_PRODUCT_HID }] };
            const prepared = await schema.prepare(values, undefined, { allocateCounters: true });
            const built = schema.build(values, undefined, { validationMode: ValidationMode.create, prepared });

            expect(built.values.positions).toEqual([
                { ref: PRODUCT_HID, sku: 'TSH-13' },
                { ref: SECOND_PRODUCT_HID, sku: 'MUG-13' },
            ]);
        });


        it('hands every entry the fields of its level and the writer\'s reader', async () => {
            getByHerpId.mockImplementation(async (id: unknown) => String(id) === PRODUCT_HID
                ? { values: { code: 'TSH' } }
                : { values: { code: 'SECRET' } });
            const readRecord = jest.fn<RecordReader>().mockImplementation((_hid, values) => values);

            const schema = positionsSchema('{{context(record:/ref.code;defaultValue:R)}}{{context(record:/note.code;defaultValue:N)}}-{{index(productSku)}}');
            // `ref` is a reference: a hid of another type is read as the product it stores; `note`
            // is a string: its hid is data.
            const values: IValues = { positions: [{ ref: 'Content__masterdata__secret.6124a5058788c5b5028d3391', note: PRODUCT_HID }] };
            const prepared = await schema.prepare(values, undefined, { allocateCounters: true, readRecord });
            const built = schema.build(values, undefined, { validationMode: ValidationMode.create, prepared });

            expect((built.values.positions as Array<IValues>)[0].sku).toBe('TSHN-13');
            expect(readRecord).toHaveBeenCalledTimes(1);
            expect(readRecord).toHaveBeenCalledWith(PRODUCT_HID, { code: 'TSH' });
        });


        it('leaves an entry\'s serial missing on a record that already exists when the writer may not read its reference', async () => {
            getByHerpId.mockImplementation(async (id: unknown) => String(id) === PRODUCT_HID
                ? { values: { code: 'TSH' } }
                : { values: { code: 'MUG' } });
            const readRecord: RecordReader = (hid, values) => hid === PRODUCT_HID ? values : undefined;

            const schema = positionsSchema('{{context(record:/ref.code;defaultValue:R)}}-{{index(productSku)}}');
            const values: IValues = { positions: [{ ref: PRODUCT_HID }, { ref: SECOND_PRODUCT_HID }] };
            const prepared = await schema.prepare(values, undefined, { allocateCounters: true, readRecord, existingRecord: true });
            const built = schema.build(values, undefined, { validationMode: ValidationMode.create, prepared });

            expect(built.values.positions).toEqual([
                { ref: PRODUCT_HID, sku: 'TSH-13' },
                { ref: SECOND_PRODUCT_HID },
            ]);
            expect(next).toHaveBeenCalledTimes(1);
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


    describe('a sensitive serial is a credential and is made only when the record is created', () => {
        const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
        const SECRET_FORMAT = '{{generate(32;abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ123456789$%&/?!)}}';

        /** The pass of a write to a stored record that misses the serial, then the create-mode rebuild ContentService.update runs. */
        async function writeExisting(field: InstanceType<typeof FieldSerial>) {
            const result = await field.prepare({ values: {}, valuesBefore: {}, path: field.path, allocateCounters: true, existingRecord: true });
            const prepared: PreparedFieldValues = new Map();
            if (result !== undefined) { prepared.set(field.path.join('/'), result); }
            return { result, value: field.validate({ validationMode: ValidationMode.create, prepared }) };
        }

        it('is generated when the record is created', async () => {
            const field = new FieldSerial({ ...fieldConfiguration, format: SECRET_FORMAT, sensitive: true });
            field.setPath(['secret']);

            expect(String(await generateFor(field))).toMatch(/^[a-zA-Z1-9$%&/?!]{32}$/);
        });

        it('is not generated by a write to a stored record that misses it, so no new secret replaces the real one', async () => {
            const field = new FieldSerial({ ...fieldConfiguration, format: SECRET_FORMAT, sensitive: true });
            field.setPath(['secret']);

            expect(await writeExisting(field)).toEqual({ result: undefined, value: undefined });
            expect(next).not.toHaveBeenCalled();
        });

        it('a serial that is not sensitive is still filled in on a stored record that misses it', async () => {
            const generated = new FieldSerial({ ...fieldConfiguration, format: SECRET_FORMAT });
            generated.setPath(['code']);
            const counted = new FieldSerial(fieldConfiguration);
            counted.setPath(['number']);

            expect(String((await writeExisting(generated)).value)).toMatch(/^[a-zA-Z1-9$%&/?!]{32}$/);
            expect((await writeExisting(counted)).value).toBe('100-02-13');
        });

        it('an update through the schema leaves the sensitive serial missing and fills in the others', async () => {
            const schema = new Schema('SensitiveSerialTest', { generateHid: false }).load({
                label: { type: 'field', name: 'label', bundle: BUNDLE, fieldType: 'string', label: 'Label', optional: true },
                secret: { ...fieldConfiguration, name: 'secret', format: SECRET_FORMAT, protected: true, sensitive: true },
                number: { ...fieldConfiguration, name: 'number' },
            } as unknown as Parameters<InstanceType<typeof Schema>['load']>[0]);
            // The secret moved into the secret store, and the number field was added after the record was stored.
            const stored: IValues = { label: 'Before' };
            const payload: IValues = { label: 'After' };

            // As ContentResolver.updateContent does it: the pass, the update build, then the rebuild in ContentService.update.
            const prepared = await schema.prepare(payload, stored, { allocateCounters: true, existingRecord: true });
            const update = schema.build(payload, stored, { prepared });
            const written = schema.build(update.values, undefined, { prepared, applyDefaults: false });

            expect(written.values).toEqual({ label: 'After', number: '100-02-13' });
        });
    });
});
