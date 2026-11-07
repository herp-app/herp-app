import { jest } from '@jest/globals';
import mongoose from 'mongoose';
import ConfigurationGenerator from '../../../../test/ConfigurationGenerator.js';
import TestSetup from '../../../../test/TestSetup.js';
import Content from '../../content/Content.js';
import ContentSchema from '../../content/ContentSchema.js';
import ContentService from '../../content/ContentService.js';
import { generateNewId } from '../../utils/idProvider/IdProvider.js';
import type { IValues } from '../BaseCollection.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import FieldReferenceMultiple, { type IFieldReferenceMultiple } from './FieldReferenceMultiple.js';
import FieldMultiple from './FieldMultiple.js';
import Resolver from '../../resolver/Resolver.js';
import { hidHex, hidType } from 'herp-types';

/**
 * @file Unit tests of FieldReferenceMultiple. They cover hid strings, hid objects, populated records
 * and the legacy `{_type, _objectId, _document}` shape as values, optional, default, protected and
 * forbidden values, empty values ('' and null, alone and as a row of a list), and the population of
 * the referenced records. The type is checked against `references` only on a write. When none is
 * listed, any content entity with a content schema is allowed. A read takes the stored reference as
 * it is. A populated record or a `_document` goes into the Resolver cache only for a build that asks
 * for it (`primeResolver`: server code building a record it loaded itself), only when the type is
 * allowed and only when the record is the one the value names. What a request carries never goes there.
 */

describe('FieldReferenceMultiple Tests', () => {
    const mockId = generateNewId('Entity');
    const contentService = ContentService.getInstance();
    jest.spyOn(contentService, 'getByNameAndId').mockImplementation(async (args: {bundle: string, entity: string, id: string}) => {
        const {bundle, entity, id} = args;
        if (mockId.toString() === id) {
            return new Content({bundle, entity, values: {test: 'hello'}}, new ContentSchema({text: {type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: 'string', label: 'test'}}, entity, bundle) );
        }
        return undefined;
    });

    const fieldConfiguration: IFieldReferenceMultiple = {
        type: "field", 
        name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
        fieldType: 'referenceMultiple',
        label: 'Test Field',
        description: 'My custom description of this field',
        optional: false,
        references: [
            {
                type: 'Entity',
            },
            {
                type: 'Bundle',
            },
        ],
    };

    it('should get all valid references', async () => {
        const field = new FieldReferenceMultiple(fieldConfiguration);

        expect(field.referenceTo).toHaveLength(2);
        expect(field.referenceTo[0].type).toEqual("Entity");
        expect(field.referenceTo[1].type).toEqual("Bundle");
    });


    it('should validate a simple hid as string', async () => {
        const field = new FieldReferenceMultiple(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create}, mockId);

        expect(typeof valid).toBe("string");
        expect(valid).toBe(mockId.toString());
    });

    it('should validate a hid object', async () => {
        const field = new FieldReferenceMultiple(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create}, {_type: mockId.getType(), _objectId: mockId.toHexString()});

        expect(typeof valid).toBe("string");
        expect(valid).toBe(mockId.toString());
    });

    // Mongo hands the stored `_objectId` back as a BSON ObjectId; validating it as a Joi object
    // threw on its getter-only `_bsontype`, so every list read of a stored value failed.
    it('reads back the stored shape, its id a BSON ObjectId', async () => {
        const field = new FieldReferenceMultiple(fieldConfiguration);
        const objectId = new mongoose.Types.ObjectId(mockId.toHexString());
        const valid = field.validate({validationMode: ValidationMode.saveRead}, {_type: mockId.getType(), _objectId: objectId, _document: objectId});

        expect(valid).toBe(mockId.toString());
        expect(() => field.validate({validationMode: ValidationMode.saveRead}, {_type: mockId.getType(), _objectId: 5})).toThrow();
    });

    it('should validate a hid as string', async () => {
        const field = new FieldReferenceMultiple(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create}, mockId.toString());

        expect(typeof valid).toBe("string");
        expect(valid).toBe(mockId.toString());
    });


    it('should not validate a hid not allowed to reference', async () => {
        const field = new FieldReferenceMultiple(fieldConfiguration);

        expect(() => {
            field.validate({validationMode: ValidationMode.create}, "Content__custom__custom." + mockId.toHexString());
        }).toThrow();
    });

    describe('without listed types', () => {
        const { references: _listed, ...anyContentConfiguration } = fieldConfiguration;
        const customerHid = "Content__crm__customers.5e46457051e6aab371ec6667";
        const assetHid = "Content__system__assets.5e46457051e6aab371ec6668";
        const ghostHid = "Content__ghost__things.5e46457051e6aab371ec6670";

        it('accepts a record of any content entity, the list unset or empty', async () => {
            for (const field of [
                new FieldReferenceMultiple(anyContentConfiguration),
                new FieldReferenceMultiple({ ...anyContentConfiguration, references: [] }),
            ]) {
                expect(field.acceptsAnyContent).toBe(true);
                expect(field.referenceTo).toEqual([]);
                expect(field.validate({validationMode: ValidationMode.create}, customerHid)).toBe(customerHid);
                expect(field.validate({validationMode: ValidationMode.create}, assetHid)).toBe(assetHid);
                expect(field.validate({validationMode: ValidationMode.create}, {
                    _type: "Content__sales__orders", _objectId: "5e46457051e6aab371ec6669",
                })).toBe("Content__sales__orders.5e46457051e6aab371ec6669");
            }
        });

        it('refuses a hid that is no content record', async () => {
            const field = new FieldReferenceMultiple(anyContentConfiguration);

            expect(() => field.validate({validationMode: ValidationMode.create}, mockId.toString())).toThrow(/no content record/);
            expect(() => field.validate({validationMode: ValidationMode.create}, "Field__string.5e46457051e6aab371ec6667")).toThrow();
        });

        it('keeps the definition without a list', async () => {
            expect(new FieldReferenceMultiple(anyContentConfiguration).getDefinition().references).toBeUndefined();
        });

        it('still checks the listed types exactly once some are listed', async () => {
            const field = new FieldReferenceMultiple({ ...anyContentConfiguration, references: [{ type: "Content__crm__customers" }] });

            expect(field.acceptsAnyContent).toBe(false);
            expect(field.validate({validationMode: ValidationMode.create}, customerHid)).toBe(customerHid);
            expect(() => field.validate({validationMode: ValidationMode.create}, assetHid)).toThrow(/not allowed/);
        });

        // A link to an entity without a content schema (a removed entity, an uninstalled app) is taken
        // and read back: it reads as its bare hid, and refusing it broke every later update of the
        // record (an update validates the whole record again).
        it('takes a content type that has no content schema, on a write and on a read', async () => {
            const field = new FieldReferenceMultiple(anyContentConfiguration);

            expect(field.validate({validationMode: ValidationMode.create}, ghostHid)).toBe(ghostHid);
            expect(field.validate({validationMode: ValidationMode.update}, ghostHid, customerHid)).toBe(ghostHid);
            expect(field.validate({validationMode: ValidationMode.saveRead}, ghostHid)).toBe(ghostHid);
        });
    });

    // Narrowing `references` later must not make the records holding another type unreadable: a
    // list validates every item on a read.
    describe('reading a stored reference', () => {
        const foreignHid = "Content__custom__custom." + mockId.toHexString();
        const objectId = new mongoose.Types.ObjectId(mockId.toHexString());
        const foreignStored = { _type: "Content__custom__custom", _objectId: objectId, _document: objectId, _model: "custom__custom" };

        it('reads back a type the list no longer names, in every read mode', async () => {
            const field = new FieldReferenceMultiple(fieldConfiguration);

            for (const validationMode of [ValidationMode.read, ValidationMode.saveLoad, ValidationMode.saveRead]) {
                expect(field.validate({validationMode}, foreignHid)).toBe(foreignHid);
                expect(field.validate({validationMode}, foreignStored)).toBe(foreignHid);
            }
        });

        it('still refuses that type on a write', async () => {
            const field = new FieldReferenceMultiple(fieldConfiguration);

            expect(() => field.validate({validationMode: ValidationMode.create}, foreignHid)).toThrow(/not allowed/);
            expect(() => field.validate({validationMode: ValidationMode.update}, foreignHid, mockId.toString())).toThrow(/not allowed/);
        });

        it('reads a list holding it', async () => {
            const list = new FieldMultiple({
                type: "field", name: "links", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "multiple", label: "Links",
                optional: true, items: fieldConfiguration,
            });

            expect(list.validate({validationMode: ValidationMode.saveRead}, [mockId.toString(), foreignStored])).toEqual([mockId.toString(), foreignHid]);
        });
    });

    // '' is what the web form seeds a new row of a list with; null is a cleared value.
    describe('an empty value', () => {
        const listOf = (items: IFieldReferenceMultiple) => new FieldMultiple({
            type: "field", name: "links", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "multiple", label: "Links",
            optional: true, items,
        });

        it('is no reference of an optional field', async () => {
            const field = new FieldReferenceMultiple({ ...fieldConfiguration, optional: true });

            for (const validationMode of [ValidationMode.create, ValidationMode.update, ValidationMode.saveRead]) {
                for (const empty of ["", null, undefined]) {
                    expect(field.validate({validationMode}, empty)).toBeUndefined();
                }
            }
        });

        it('stays null where empty values are kept', async () => {
            const field = new FieldReferenceMultiple({ ...fieldConfiguration, optional: true });

            expect(field.validate({validationMode: ValidationMode.create, keepEmptyValues: true}, null)).toBeNull();
        });

        it('is refused by a required field on creation only', async () => {
            const field = new FieldReferenceMultiple(fieldConfiguration);

            expect(() => field.validate({validationMode: ValidationMode.create}, "")).toThrow(/not an id/);
            expect(() => field.validate({validationMode: ValidationMode.create}, null)).toThrow(/not an id/);
            expect(field.validate({validationMode: ValidationMode.update}, "")).toBeUndefined();
            expect(field.validate({validationMode: ValidationMode.saveRead}, "")).toBeUndefined();
        });

        it('leaves an empty row out of a list', async () => {
            const hid = mockId.toString();
            const optionalItems = listOf({ ...fieldConfiguration, optional: true });

            expect(optionalItems.validate({validationMode: ValidationMode.create}, ["", hid])).toEqual([hid]);
            expect(optionalItems.validate({validationMode: ValidationMode.create}, [hid, null])).toEqual([hid]);
            expect(optionalItems.validate({validationMode: ValidationMode.update}, ["", hid], [hid])).toEqual([hid]);

            // A required item: an update drops the row as well, a creation refuses it.
            const requiredItems = listOf(fieldConfiguration);
            expect(requiredItems.validate({validationMode: ValidationMode.update}, ["", hid], [hid])).toEqual([hid]);
            expect(() => requiredItems.validate({validationMode: ValidationMode.create}, ["", hid])).toThrow(/not an id/);
        });
    });

    it('should validate optional data', async () => {
        const field = new FieldReferenceMultiple({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid).toBeUndefined();
    });

    it('required field should be optional on update', async () => {
        const field = new FieldReferenceMultiple(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, 'hello world');

        expect(valid.toString()).toBe('hello world');
    });

    it('should set default value', async () => {
        const field = new FieldReferenceMultiple({
            ...fieldConfiguration,
            optional: true,
            defaultValue: 'hello world',
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid.toString()).toBe('hello world');
    });

    it('should throw error on invalid data', async () => {
        const field = new FieldReferenceMultiple(fieldConfiguration);

        const data = true;

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, data);
        }).toThrow();
    });

    it('should throw error on empty data', async () => {
        const field = new FieldReferenceMultiple(fieldConfiguration);

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create});
        }).toThrow();
    });

    it('should protect the fields value on update', async () => {
        const field = new FieldReferenceMultiple(fieldConfiguration);

        const value1 = field.validate({validationMode: ValidationMode.create}, mockId, generateNewId('content').toString());
        expect(value1.toString()).toEqual(mockId.toString());

        const protectedField = field.protect();
        
        const oldId = generateNewId('content').toString();
        const value2 = protectedField.validate({validationMode: ValidationMode.update}, mockId.toString(), oldId);
        expect(value2.toString()).toEqual(oldId);
    });

    it('should take initial value of a protected field', async () => {
        const field = new FieldReferenceMultiple(fieldConfiguration);
        field.protect();

        const value2 = field.validate({validationMode: ValidationMode.create}, mockId);
        expect(value2.toString()).toEqual(mockId.toString());
    });

    describe("Deeper tests with population", () => {

        const test = new TestSetup();

        const tasksBundle = ConfigurationGenerator.bundles.bundle({name: "tasks"});
        test.addConfiguration(tasksBundle);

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

        const fieldConfigurationContent: IFieldReferenceMultiple = {
            type: "field", 
            name: "test",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
            fieldType: 'referenceMultiple',
            label: 'Task Field',
            description: 'My custom description of this field',
            optional: false,
            references: [
                { type: 'Content__tasks__task', },
                { type: 'Content__system__users', },
            ],
        };

        const task: IValues = {
            _hid: "Content__tasks__task.5e46457051e6aab371ec6667",
            title: "Homework",
            done: false,
            ...systemFieldsValues,
        };
        let tasksTaskSchema;
        let tasksTaskContent;

        beforeAll(async () => {
            await test.beforeAll();

            tasksTaskSchema = new ContentSchema({
                title: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00",  fieldType: "string", label: "Title"},
                done: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "boolean", label: "Done"},
            }, "tasks", "task");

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
            const field = new FieldReferenceMultiple(fieldConfigurationContent);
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


        it("should take value but fetch data on request.", async () => {
            const field = new FieldReferenceMultiple(fieldConfigurationContent);
            const value = field.validate({validationMode: ValidationMode.create}, "Content__tasks__task.5e46457051e6aab371ec6667");

            expect(typeof value).toBe("string");
            expect(value).toBe(task._hid);
            const tasks = await Resolver.resolve("BaseCollection", value as string);
            expect(tasks.values._hid).toBe(task._hid);
            expect(tasks.values.title).toBe(task.title);
            expect(tasks.values.done).toBeFalsy();
        });


        it("should take object format unpopulated", async () => {
            const field = new FieldReferenceMultiple(fieldConfigurationContent);
            const value = field.validate({validationMode: ValidationMode.create}, {
                _objectId: hidHex(task._hid as string),
                _type: hidType(task._hid as string),
            });

            expect(typeof value).toBe("string");
            expect(value).toBe(task._hid);
            expect(contentServiceMockGetContent).not.toHaveBeenCalled();
        });

        it("should take object format populated", async () => {
            Resolver.clearCache();
            const field = new FieldReferenceMultiple(fieldConfigurationContent);
            // The shape the database returns a populated value in, built by server code that loaded it.
            const value = field.validate({validationMode: ValidationMode.saveLoad, primeResolver: true}, {
                _objectId: hidHex(task._hid as string),
                _type: hidType(task._hid as string),
                _document: task,
            });

            expect(typeof value).toBe("string");
            expect(value).toBe(task._hid);
            const tasks = await Resolver.resolve("BaseCollection", value as string);
            expect(tasks.values._hid).toBe(task._hid);
            expect(tasks.values.title).toBe(task.title);
            expect(tasks.values.done).toBeFalsy();
            expect(contentServiceMockGetContent).not.toHaveBeenCalled();
        });

        it("never lets a populated record a request carries stand in for the stored one, in either shape", async () => {
            const field = new FieldReferenceMultiple(fieldConfigurationContent);
            const forged = {...task, title: "Forged"};
            const shapes: Array<unknown> = [
                forged,
                { _type: hidType(task._hid as string), _objectId: hidHex(task._hid as string), _document: forged },
            ];
            for (const shape of shapes) {
                Resolver.clearCache();
                contentServiceMockGetContent.mockClear();
                expect(field.validate({validationMode: ValidationMode.create}, shape)).toBe(task._hid);
                const tasks = await Resolver.resolve("BaseCollection", task._hid as string);
                expect(tasks.values.title).toBe(task.title);
                expect(contentServiceMockGetContent).toHaveBeenCalledTimes(1);
            }
        });

        it("stages nothing of a type it does not list, or a _document that is another record, even when asked to", async () => {
            const primeRaw = jest.spyOn(Resolver, 'primeRaw').mockImplementation(() => undefined);
            try {
                const field = new FieldReferenceMultiple(fieldConfigurationContent);
                const unlisted = { ...task, _hid: "Content__other__thing.5e46457051e6aab371ec6667" };
                // A read takes the stored reference back, but it does not stage the record.
                expect(field.validate({validationMode: ValidationMode.saveLoad, primeResolver: true}, unlisted)).toBe(unlisted._hid);
                expect(field.validate({validationMode: ValidationMode.saveLoad, primeResolver: true}, {
                    _type: "Content__other__thing", _objectId: "5e46457051e6aab371ec6667", _document: unlisted,
                })).toBe(unlisted._hid);
                // A legacy value whose `_document` is not the record its `_type` and `_objectId` name.
                expect(field.validate({validationMode: ValidationMode.saveLoad, primeResolver: true}, {
                    _type: "Content__tasks__task", _objectId: "5e46457051e6aab371ec6667",
                    _document: { ...task, _hid: "Content__tasks__task.5e46457051e6aab371ec7777" },
                })).toBe(task._hid);
                expect(primeRaw).not.toHaveBeenCalled();
            } finally {
                primeRaw.mockRestore();
            }
        });

    });

    it("should validate forbidden field as undefined", async () => {
        const field = new FieldReferenceMultiple({
            ...fieldConfiguration,
            optional: true,
        });
        field.forbid();

        const valid = field.validate({validationMode: ValidationMode.create}, "Content__tasks__task.5e46457051e6aab371ec6667");
        
        expect(valid).toBeUndefined();
    });


    it("forbidden field on update should return old value", async () => {
        const field = new FieldReferenceMultiple(fieldConfiguration);
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, "Content__tasks__task.5e46457051e6aab371ec8888", "Content__tasks__task.5e46457051e6aab371ec6667");

        expect(valid).toBe("Content__tasks__task.5e46457051e6aab371ec6667");
    });


});
