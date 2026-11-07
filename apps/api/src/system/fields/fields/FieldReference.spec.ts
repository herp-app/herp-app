import { jest } from '@jest/globals';
import ConfigurationGenerator from '../../../../test/ConfigurationGenerator.js';
import TestSetup from '../../../../test/TestSetup.js';
import Content from '../../content/Content.js';
import ContentSchema from '../../content/ContentSchema.js';
import ContentService from '../../content/ContentService.js';
import { generateNewId } from '../../utils/idProvider/IdProvider.js';
import type { IValues } from '../BaseCollection.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import FieldReference, { type IFieldReference } from './FieldReference.js';
import FieldMultiple from './FieldMultiple.js';
import FieldKeyValue from './FieldKeyValue.js';
import Resolver from '../../resolver/Resolver.js';
import HerpId from '../../utils/idProvider/IdProvider.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import { hidHex } from 'herp-types';

/**
 * @file Unit tests of FieldReference: validation of hid strings, bare ObjectIds and populated
 * records, the report (not yet refusal) of a value of another type than the referenced one (one per
 * list or map, capped in length), defaults, protection, forbidden fields and the Resolver priming of
 * a populated value: only a build that asks for it (`primeResolver`, server code building a record
 * it loaded itself) stages a populated record, and only one of the referenced type; what a request
 * carries is never staged.
 */

describe('FieldReference Tests', () => {
    const mockId = generateNewId('Entity').toString();
    const contentService = ContentService.getInstance();
    jest.spyOn(contentService, 'getByNameAndId').mockImplementation(async (args: {bundle: string, entity: string, id: string}) => {
        const {bundle, entity, id} = args;
        if (mockId === id) {
            return new Content({bundle, entity, values: {test: 'hello'}}, new ContentSchema({text: {type: "field",  name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: 'string', label: 'test'}}, entity, bundle) );
        }
        return undefined;
    });

    const fieldConfiguration: IFieldReference = {
        type: "field", 
        name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
        fieldType: 'reference',
        label: 'Test Field',
        description: 'My custom description of this field',
        optional: false,
        reference: {
            type: 'Entity',
        },
    };

    it('should declare the reference settings with a filter-typed filter setting', () => {
        // The designer's field editor renders `reference.filter` through the
        // real filter builder — that hinges on this definition arriving with
        // `fieldType: "filter"` (SchemaStarter meta carry-over).
        const definition = FieldReference.schema.getDefinition();
        const reference = definition.reference as typeof definition.reference & { fields?: Record<string, typeof definition.reference> };

        expect(reference.fieldType).toBe('document');
        expect(reference.fields?.type.fieldType).toBe('reference');
        expect((reference.fields?.type as { reference?: { type: string } }).reference).toEqual({ type: 'Entity' });
        expect(reference.fields?.filter.fieldType).toBe('filter');
        expect(reference.fields?.filter.optional).toBe(true);
    });

    it('should validate data', async () => {
        const field = new FieldReference(fieldConfiguration);
        
        const valid = field.validate({validationMode: ValidationMode.create}, mockId);

        expect(valid.toString()).toBe(mockId);
    });

    it('rejects a value that is not an id as a validation error naming the field', () => {
        const field = new FieldReference(fieldConfiguration);

        // A plain label stored in a reference used to escape as a BSONError.
        expect(() => field.validate({validationMode: ValidationMode.create}, 'sale')).toThrow(/"sale" is not a valid reference id/);
        expect(() => field.validate({validationMode: ValidationMode.create}, 'Entity.not-hex')).toThrow(/not a valid reference id/);
    });

    // A value of another type is reported, not refused, until the known writers of such values are
    // fixed; it is taken as it always was (see the @file comment of FieldReference).
    describe('a value of another type than the referenced one', () => {
        const order = 'Content__his__order.5e46457051e6aab371ec6667';
        const orderAsEntity = 'Entity.5e46457051e6aab371ec6667';
        let log: jest.SpiedFunction<SystemLogMessageService["log"]>;
        let primeRaw: jest.SpiedFunction<typeof Resolver.primeRaw>;

        beforeEach(() => {
            log = jest.spyOn(SystemLogMessageService.getInstance(), 'log').mockImplementation(options => ({
                id: 'log', timestamp: '', category: 'data', readableOnUi: false, ...options,
            }));
            primeRaw = jest.spyOn(Resolver, 'primeRaw').mockImplementation(() => undefined);
        });
        afterEach(() => {
            log.mockRestore();
            primeRaw.mockRestore();
        });

        it('takes a hid string into the field\'s type as before and reports it once', () => {
            const field = new FieldReference(fieldConfiguration);
            field.setPath(['foreignString']);

            expect(field.validate({validationMode: ValidationMode.create}, order)).toBe(orderAsEntity);
            expect(field.validate({validationMode: ValidationMode.update}, order, mockId)).toBe(orderAsEntity);
            // Another instance of the same field (a rebuilt schema) shares the report.
            const rebuilt = new FieldReference(fieldConfiguration);
            rebuilt.setPath(['foreignString']);
            expect(rebuilt.validate({validationMode: ValidationMode.create}, order)).toBe(orderAsEntity);

            expect(log).toHaveBeenCalledTimes(1);
            expect(log.mock.calls[0][0]).toMatchObject({ variant: 'warning', category: 'data', source: 'server', readableOnUi: false });
            expect(log.mock.calls[0][0].message).toContain('[foreignString] references Entity');
            expect(log.mock.calls[0][0].message).toContain(`"${order}" of Content__his__order`);
            expect(log.mock.calls[0][0].message).toContain(`stored as "${orderAsEntity}"`);
        });

        it('reports each foreign type of a path once', () => {
            const field = new FieldReference(fieldConfiguration);
            field.setPath(['foreignTypes']);

            field.validate({validationMode: ValidationMode.create}, order);
            field.validate({validationMode: ValidationMode.create}, 'Content__his__customer.5e46457051e6aab371ec6667');
            field.validate({validationMode: ValidationMode.create}, 'Content__his__customer.5e46457051e6aab371ec7777');

            expect(log).toHaveBeenCalledTimes(2);
            expect(log.mock.calls[1][0].message).toContain('of Content__his__customer');
        });

        it('takes a HerpId into the field\'s type as before and reports it', () => {
            const field = new FieldReference(fieldConfiguration);
            field.setPath(['foreignHerpId']);

            expect(field.validate({validationMode: ValidationMode.create}, new HerpId(order))).toBe(orderAsEntity);
            expect(log).toHaveBeenCalledTimes(1);
            expect(log.mock.calls[0][0].message).toContain('[foreignHerpId]');
        });

        // A list stamps each item's position into the path; one list of foreign hids is one report,
        // not one per item — a long list would otherwise use up the bound for every other field.
        it('reports the items of a list once, whatever their position', () => {
            const field = new FieldMultiple({
                type: 'field',
                name: 'lines',
                bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                fieldType: 'multiple',
                label: 'Lines',
                items: { ...fieldConfiguration, name: 'line' },
            });
            field.setPath(['foreignLines']);

            expect(field.validate({validationMode: ValidationMode.create}, [order, order, order])).toEqual([orderAsEntity, orderAsEntity, orderAsEntity]);

            expect(log).toHaveBeenCalledTimes(1);
            expect(log.mock.calls[0][0].message).toContain('[foreignLines.0] references Entity');
        });

        // A key-value field stamps each entry's KEY into the path; one map of foreign hids is one
        // report, not one per key — on create and on update, directly or in a document of an entry.
        it('reports the entries of a key-value map once, whatever their key', () => {
            const keys = Array.from({ length: 20 }, (_, index) => `key${index}`);
            const map = new FieldKeyValue({
                type: 'field',
                name: 'byKey',
                bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                fieldType: 'keyValue',
                label: 'By key',
                items: { ...fieldConfiguration, name: 'entry' },
            });
            map.setPath(['foreignMap']);

            expect(map.validate({validationMode: ValidationMode.create}, Object.fromEntries(keys.map(key => [key, order]))))
                .toEqual(Object.fromEntries(keys.map(key => [key, orderAsEntity])));
            expect(map.validate({validationMode: ValidationMode.update}, { extra: order }, { key0: mockId }))
                .toEqual({ key0: mockId, extra: orderAsEntity });

            const documents = new FieldKeyValue({
                type: 'field',
                name: 'documentsByKey',
                bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                fieldType: 'keyValue',
                label: 'Documents by key',
                items: {
                    type: 'field',
                    name: 'entry',
                    bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                    fieldType: 'document',
                    label: 'Entry',
                    fields: { target: { ...fieldConfiguration, name: 'target' } },
                },
            });
            documents.setPath(['foreignDocuments']);
            documents.validate({validationMode: ValidationMode.create}, Object.fromEntries(keys.map(key => [key, { target: order }])));

            expect(log).toHaveBeenCalledTimes(2);
            expect(log.mock.calls[0][0].message).toContain('[foreignMap.key0] references Entity');
            expect(log.mock.calls[1][0].message).toContain('[foreignDocuments.key0.target] references Entity');
        });

        // Only the segment a key-value field puts after its own path is a key: sibling fields of a
        // document keep their own reports, also next to a map.
        it('keeps ordinary field names apart while folding map keys', () => {
            for (const name of ['first', 'second']) {
                const field = new FieldReference(fieldConfiguration);
                field.setPath(['foreignNested', name]);
                field.validate({validationMode: ValidationMode.create}, order);
            }
            const map = new FieldKeyValue({
                type: 'field',
                name: 'third',
                bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                fieldType: 'keyValue',
                label: 'Third',
                items: { ...fieldConfiguration, name: 'entry' },
            });
            map.setPath(['foreignNested', 'third']);
            map.validate({validationMode: ValidationMode.create}, { x: order, y: order, z: order });

            expect(log.mock.calls.map(([options]) => options.message.match(/\[([^\]]+)\]/)?.[1]))
                .toEqual(['foreignNested.first', 'foreignNested.second', 'foreignNested.third.x']);
        });

        // A populated record's `_hid` is whatever the writer sent: a huge one must neither bloat the
        // process-wide set of reports nor the system log.
        it('caps an oversized hid in the report and in what it remembers', () => {
            const field = new FieldReference(fieldConfiguration);
            field.setPath(['foreignHuge']);
            const hugeType = `Content__his__${'x'.repeat(100_000)}`;
            const huge = `${hugeType}.5e46457051e6aab371ec6667`;

            // The value is taken as before; only the report is capped.
            expect(field.validate({validationMode: ValidationMode.create}, { _hid: huge, title: 'Huge' })).toBe(huge);
            expect(field.validate({validationMode: ValidationMode.create}, huge)).toBe(orderAsEntity);

            expect(log).toHaveBeenCalledTimes(1);
            const message = log.mock.calls[0][0].message;
            expect(message.length).toBeLessThan(2_000);
            expect(message).toContain('[foreignHuge] references Entity, but was given "Content__his__xxx');
            expect(message).toContain('…');
            const remembered = (FieldReference as unknown as { _reportedForeignTypes: Set<string> })._reportedForeignTypes;
            expect(Math.max(...[...remembered].map(key => key.length))).toBeLessThan(2_000);
        });

        it('keeps the hid of a populated record as before, reports it and does not prime it', () => {
            const field = new FieldReference(fieldConfiguration);
            field.setPath(['foreignRecord']);
            const record: IValues = { _hid: order, title: 'Order' };

            expect(field.validate({validationMode: ValidationMode.create}, record)).toBe(order);
            expect(field.validate({validationMode: ValidationMode.create, primeResolver: true}, record)).toBe(order);

            expect(primeRaw).not.toHaveBeenCalled();
            expect(log).toHaveBeenCalledTimes(1);
            expect(log.mock.calls[0][0].message).toContain(`[foreignRecord] references Entity, but was given "${order}"`);
        });

        // A read takes back what is stored; a stale prefix (an entity renamed since the write) is
        // nothing its reader can fix, and every read of it would report again.
        it('does not report on a read, and still does not prime a record of another type', () => {
            const field = new FieldReference(fieldConfiguration);
            field.setPath(['foreignRead']);

            for (const validationMode of [ValidationMode.read, ValidationMode.saveLoad, ValidationMode.saveRead]) {
                expect(field.validate({validationMode}, order)).toBe(orderAsEntity);
                expect(field.validate({validationMode, primeResolver: true}, { _hid: order, title: 'Order' })).toBe(order);
            }

            expect(primeRaw).not.toHaveBeenCalled();
            expect(log).not.toHaveBeenCalled();
        });

        it('takes a populated record, a HerpId and a hid of its type and a bare ObjectId unchanged', () => {
            const field = new FieldReference(fieldConfiguration);
            const record: IValues = { _hid: mockId, name: 'entity' };

            expect(field.validate({validationMode: ValidationMode.create}, record)).toBe(mockId);
            expect(field.validate({validationMode: ValidationMode.create}, new HerpId(mockId))).toBe(mockId);
            expect(field.validate({validationMode: ValidationMode.create}, mockId)).toBe(mockId);
            expect(field.validate({validationMode: ValidationMode.create}, hidHex(mockId))).toBe(mockId);

            // What a request carries is never staged in the shared Resolver cache.
            expect(primeRaw).not.toHaveBeenCalled();
            expect(log).not.toHaveBeenCalled();
        });

        it('stages a populated record of its type only for a build that asks for it (server code that loaded it)', () => {
            const field = new FieldReference(fieldConfiguration);
            const record: IValues = { _hid: mockId, name: 'entity' };

            for (const validationMode of [ValidationMode.create, ValidationMode.update, ValidationMode.read, ValidationMode.saveLoad, ValidationMode.saveRead]) {
                expect(field.validate({validationMode}, record)).toBe(mockId);
            }
            expect(primeRaw).not.toHaveBeenCalled();

            expect(field.validate({validationMode: ValidationMode.saveRead, primeResolver: true}, record)).toBe(mockId);
            expect(primeRaw).toHaveBeenCalledTimes(1);
            expect(primeRaw).toHaveBeenCalledWith(mockId, record);
        });
    });

    it('should validate optional data', async () => {
        const field = new FieldReference({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid).toBeUndefined();
    });

    it('required field should be optional on update', async () => {
        const field = new FieldReference(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, 'hello world');

        expect(valid.toString()).toBe('hello world');
    });

    it('should set default value', async () => {
        const field = new FieldReference({
            ...fieldConfiguration,
            optional: true,
            defaultValue: 'hello world',
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid.toString()).toBe('hello world');
    });

    it('should throw error on invalid data', async () => {
        const field = new FieldReference(fieldConfiguration);

        const data = true;

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, data);
        }).toThrow();
    });

    it('should throw error on empty data', async () => {
        const field = new FieldReference(fieldConfiguration);

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create});
        }).toThrow();
    });

    it('should protect the fields value on update', async () => {
        const field = new FieldReference(fieldConfiguration);

        const value1 = field.validate({validationMode: ValidationMode.create}, mockId, generateNewId('content').toString());
        expect(value1.toString()).toEqual(mockId);

        const protectedField = field.protect();
        
        const oldId = generateNewId('content').toString();
        const value2 = protectedField.validate({validationMode: ValidationMode.update}, mockId, oldId);
        expect(value2.toString()).toEqual(oldId);
    });

    it('should take initial value of a protected field', async () => {
        const field = new FieldReference(fieldConfiguration);
        field.protect();

        const value2 = field.validate({validationMode: ValidationMode.create}, mockId);
        expect(value2.toString()).toEqual(mockId);
    });

    describe("Deeper tests with population", () => {

        const test = new TestSetup();

        const systemFieldsValues = {
            createdBy: "Content__system__users.60225da27a5b7d4bff0bf776",
            updatedBy: "Content__system__users.60225da27a5b7d4bff0bf776",
            createdAt: new Date(),
            updatedAt: new Date(),
            // Inline ContentSchemas built for unregistered entities default to
            // tenant-scoped (see ContentSchema), so test content needs a tenant.
            tenant: "Content__system__tenants.5e46457051e6aab371ec6667",
        };

        const contentServiceMockGetContent = jest.spyOn(ContentService.getInstance(), "getByNameAndId");
        const contentServiceMockGetSchema = jest.spyOn(ContentService.getInstance(), "getContentSchemaByName");

        const taskBundle = ConfigurationGenerator.bundles.bundle({name: "tasks"});
        test.addConfiguration(taskBundle);

        const fieldConfigurationContent: IFieldReference = {
            type: "field", 
            name: "test",
            bundle: taskBundle._hid.toString(), 
            fieldType: 'reference',
            label: 'Task Field',
            description: 'My custom description of this field',
            optional: false,
            reference: {
                type: 'Content__tasks__task',
            },
        };

        const task: IValues = {
            _hid: "Content__tasks__task.5e46457051e6aab371ec6667",
            title: "Homework",
            done: false,
            ...systemFieldsValues,
        };

        let tasksTaskSchema: ContentSchema;
        let tasksTaskContent: Content;

    
        beforeAll(async () => {
            await test.beforeAll();

            tasksTaskSchema = new ContentSchema({
                title: { type: "field", name: "title", bundle: taskBundle._hid.toString(), fieldType: "string", label: "Title"},
                done: { type: "field", name: "done", bundle: taskBundle._hid.toString(), fieldType: "boolean", label: "Done"},
            }, taskBundle.name, "task");

            tasksTaskContent = tasksTaskSchema.build(task);
        });
        beforeEach(async () => {
            await test.beforeEach();
            contentServiceMockGetContent.mockReturnValue(Promise.resolve(tasksTaskContent));
            contentServiceMockGetSchema.mockReturnValue(tasksTaskSchema);
        });
        afterEach(async () => {
            await test.afterEach();
            contentServiceMockGetSchema.mockClear();
            contentServiceMockGetContent.mockClear();
        });
        afterAll(async () => {
            await test.afterAll();
        });

        it("should take also populated data", async () => {
            const field = new FieldReference(fieldConfigurationContent);
            // Server code building a record it loaded itself: no re-fetch of what it populated.
            const value = field.validate({validationMode: ValidationMode.saveLoad, primeResolver: true}, task);

            expect(typeof value).toBe("string");
            expect(value).toBe(task._hid);
            const tasks = await Resolver.resolve("BaseCollection", value as string);
            expect(tasks.values._hid).toBe(task._hid);
            expect(tasks.values.title).toBe(task.title);
            expect(tasks.values.done).toBeFalsy();
            expect(contentServiceMockGetContent).not.toHaveBeenCalled();
        });


        it("never lets a populated record a request carries stand in for the stored one", async () => {
            Resolver.clearCache();
            const field = new FieldReference(fieldConfigurationContent);
            const value = field.validate({validationMode: ValidationMode.create}, {...task, title: "Forged"});

            expect(value).toBe(task._hid);
            const tasks = await Resolver.resolve("BaseCollection", value as string);
            expect(tasks.values.title).toBe(task.title);
            expect(contentServiceMockGetContent).toHaveBeenCalledTimes(1);
        });


        it("should take value but fetch data on request.", async () => {
            const field = new FieldReference(fieldConfigurationContent);
            const value = field.validate({validationMode: ValidationMode.create}, "Content__tasks__task.5e46457051e6aab371ec6667");

            expect(typeof value).toBe("string");
            expect(value).toBe(task._hid);
            const tasks = await Resolver.resolve("BaseCollection", value as string);
            expect(tasks.values._hid).toBe(task._hid);
            expect(tasks.values.title).toBe(task.title);
            expect(tasks.values.done).toBeFalsy();
        });

    });

    it("should validate forbidden field as undefined", async () => {
        const field = new FieldReference({
            ...fieldConfiguration,
            optional: true,
        });
        field.forbid();
        
        const valid = field.validate({validationMode: ValidationMode.create}, "Content_tasks_task.5e46457051e6aab371ec6667");
        
        expect(valid).toBeUndefined();
    });


    it("forbidden field on update should return old value", async () => {
        const field = new FieldReference(fieldConfiguration);
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, "Content_tasks_task.5e46457051e6aab371ec8888", "Content_tasks_task.5e46457051e6aab371ec6667");

        expect(valid.toString()).toBe("Content_tasks_task.5e46457051e6aab371ec6667");
    });

    // Last on purpose: it fills the process-wide set of reports, so no later test could report.
    it("stops reporting foreign types after a bounded number of them", () => {
        const log = jest.spyOn(SystemLogMessageService.getInstance(), 'log').mockImplementation(options => ({
            id: 'log', timestamp: '', category: 'data', readableOnUi: false, ...options,
        }));
        const field = new FieldReference(fieldConfiguration);

        for (let i = 0; i < 500; i++) {
            // Distinct fields: a numeric segment is a list position and would share one report.
            field.setPath(['bulk', `field${i}`]);
            field.validate({validationMode: ValidationMode.create}, 'Content__his__order.5e46457051e6aab371ec6667');
        }

        expect(log.mock.calls.length).toBeGreaterThan(0);
        expect(log.mock.calls.length).toBeLessThan(500);
        expect(log.mock.calls[log.mock.calls.length - 1][0].message).toContain('Further mismatches are not reported until the next restart.');
        log.mockRestore();
    });

});
