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
import Resolver from '../../resolver/Resolver.js';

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
                type: 'Content__tasks__task.5e46457051e6aab371ec6667',
            },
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
                title: { type: "field", name: "title", bundle: taskBundle._hid.toString(), fieldType: "string", label: "Title"},
                done: { type: "field", name: "done", bundle: taskBundle._hid.toString(), fieldType: "boolean", label: "Done"},
            }, taskBundle._hid.toString(), "task");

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
            const value = field.validate({validationMode: ValidationMode.create}, task);

            expect(typeof value).toBe("string");
            expect(value).toBe(task._hid);
            const tasks = await Resolver.resolve("BaseCollection", value as string);
            expect(tasks.values._hid).toBe(task._hid);
            expect(tasks.values.title).toBe(task.title);
            expect(tasks.values.done).toBeFalsy();
            expect(contentServiceMockGetContent).not.toHaveBeenCalled();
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

});
