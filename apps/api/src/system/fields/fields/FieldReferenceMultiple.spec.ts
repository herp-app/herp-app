import { jest } from '@jest/globals';
import ConfigurationGenerator from '../../../../test/ConfigurationGenerator.js';
import TestSetup from '../../../../test/TestSetup.js';
import Content from '../../content/Content.js';
import ContentSchema from '../../content/ContentSchema.js';
import ContentService from '../../content/ContentService.js';
import { generateNewId } from '../../utils/idProvider/IdProvider.js';
import type { IValues } from '../BaseCollection.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import FieldReferenceMultiple, { type IFieldReferenceMultiple } from './FieldReferenceMultiple.js';
import Resolver from '../../resolver/Resolver.js';
import { hidHex, hidType } from 'herp-types';

/**
 * @file Unit tests of FieldReferenceMultiple. They cover hid strings, hid objects, populated records
 * and the legacy `{_type, _objectId, _document}` shape as values, the allowed reference types,
 * optional, default, protected and forbidden values, and the population of the referenced records.
 * A populated record or a `_document` goes into the Resolver cache only for a build that asks for it
 * (`primeResolver`: server code building a record it loaded itself), only when the type is allowed
 * and only when the record is the one the value names. What a request carries never goes there.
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

        it("stages nothing of a type it refuses, or a _document that is another record, even when asked to", async () => {
            const primeRaw = jest.spyOn(Resolver, 'primeRaw').mockImplementation(() => undefined);
            try {
                const field = new FieldReferenceMultiple(fieldConfigurationContent);
                const refused = { ...task, _hid: "Content__other__thing.5e46457051e6aab371ec6667" };
                expect(() => field.validate({validationMode: ValidationMode.saveLoad, primeResolver: true}, refused)).toThrow(/is not allowed/);
                expect(() => field.validate({validationMode: ValidationMode.saveLoad, primeResolver: true}, {
                    _type: "Content__other__thing", _objectId: "5e46457051e6aab371ec6667", _document: refused,
                })).toThrow(/is not allowed/);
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
