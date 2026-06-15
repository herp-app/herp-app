import { jest } from '@jest/globals';
import type { IEntity } from "../system/entities/Entity.js";
import ValidationError from "../system/schemas/ValidationError.js";
import EntityResolver from "./EntityResolver.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import SocketService from "../api/websocket/SocketService.js";
import PermissionError from "../system/permissions/PermissionError.js";

// @ts-ignore
SocketService.getInstance = jest.fn().mockImplementation(() => { 
    return {getNamespace: () => ({emit: () => {}})}; 
});

describe("Test EntityResolver", () => {

    const test = new TestSetup();

    let entity;

    beforeAll(async () => {
        const bundle = ConfigurationGenerator.bundles.bundle();
        entity = ConfigurationGenerator.entities.entity({
            fields: [{...ConfigurationGenerator.fields.fieldString(), name: "text"}],
            numberOfFields: 0,
            bundle: bundle._hid.toString(),
        });
        test.addConfiguration(bundle);
        test.addConfiguration(entity);

        test.spy(SocketService.getInstance(), "getNamespace").mockImplementation(() => ({
            sendEvent: jest.fn(),
        }));

        await test.beforeAll();
    });
    beforeEach(async () => {
        await test.beforeEach();
    });
    afterEach(async () => {
        await test.afterEach();
    });
    afterAll(async () => {
        await test.afterAll();
    });


    it('smoke test', () => {
        expect(EntityResolver.getInstance()).toBeInstanceOf(EntityResolver);
    });

    describe("getEntities", () => {


        it("should get all Entities with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Entity", ["read"]),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));
            const entities = await EntityResolver.getInstance().getEntities({user});
            const entitiesList = entities.data.filter(item => item.bundle.toString() === entity.bundle.toString());
           expect(entitiesList.length).toBe(1);
        });
    
    
        it("should get no Entities without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__system__user", ["read"]),
            ]));
            expect.assertions(1);

            try {
                await EntityResolver.getInstance().getEntities({user});
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });


    describe("getEntity by ID", () => {

        it("should get a Entity with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Entity", ["read"]),
            ]));
            const fetchedEntity = await EntityResolver.getInstance().getEntityById(entity._hid, user);
           expect(fetchedEntity.name).toBe(entity.name);
        });
    
    
        it("should get no Entities without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__system__user", ["read"]),
            ]));

            expect.assertions(1);
            try {
                await EntityResolver.getInstance().getEntityById(entity._hid, user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });

    describe("createEntity", () => {

        it("should create an Entity", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            let newEntity: IEntity = {
                ...ConfigurationGenerator.entities.entity({numberOfFields: 3}),
                name: "createdEntity",
            };
            let createdEntity = await EntityResolver.getInstance().createEntity(newEntity, user);
            
            delete createdEntity._hid;
            delete newEntity._hid;

           expect(createdEntity).toEqual(JSON.parse(JSON.stringify(newEntity)));
        });


        it("should create an Entity with partial permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Bundle", ["read"]),
                ContentGenerator.users.permission("Entity", ["create"], {type: "disallow", fields: ["description"]}),
                ContentGenerator.users.permission("Entity", ["all"]),
            ]));
            const newEntity: IEntity = {
                ...ConfigurationGenerator.entities.entity({numberOfFields: 3}),
                name: "entityPartialPermission",
                description: "my description witch should be cleared",
            };
    
            const createdEntity = await EntityResolver.getInstance().createEntity(newEntity, user);
            expect(createdEntity.description).toBeUndefined();
        });
      
      
        it("should not create a entity with a required field without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Entity", ["all"], {type: "disallow", fields: ["name"]}),
                ContentGenerator.users.permission("Entity", ["all"]),
            ]));
            const newEntity: IEntity = ConfigurationGenerator.entities.entity({numberOfFields: 3});

            expect.assertions(1);
            try {
                await EntityResolver.getInstance().createEntity(newEntity, user);
            } catch (e) {
                expect(e instanceof ValidationError).toBeTruthy();
            }
        });
        
    });



    describe("updateEntity", () => {

        it("should update a Entity", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Bundle", ["read"]),
                ContentGenerator.users.permission("Entity", ["all"]),
            ]));

            const updateEntity: Partial<IEntity> = {
                label: "My Entity",
            };

            const updatedEntity = await EntityResolver.getInstance().updateEntity(entity._hid, updateEntity, user);

            const expectedEntity = JSON.parse(JSON.stringify(entity));
            // persisted entities normalize `fields` to hid strings
            expectedEntity.fields.text = expectedEntity.fields.text._hid;

           expect(updatedEntity).toEqual({
               ...expectedEntity,
               ...updateEntity,
           });
        });


        it("should update an Entity with partial permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Entity", ["update"], {type: "disallow", fields: ["label"]}),
                ContentGenerator.users.permission("Entity", ["all"]),
            ]));
            const newEntity: Partial<IEntity> = {
                label: "My new Entity",
                description: "my description",
            };
    
            const updatedEntity = await EntityResolver.getInstance().updateEntity(entity._hid, newEntity, user);
           expect(updatedEntity.label).toBe("My Entity");
           expect(updatedEntity.description).toBe("my description");
        });
      
      
        it("should update a entity with a required field without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Entity", ["all"], {type: "disallow", fields: ["name"]}),
                ContentGenerator.users.permission("Entity", ["all"]),
            ]));
            const newEntity: Partial<IEntity> = {
                name: "my",
                label: "My new Entity",
                type: "entity",
                bundle: "myEntity",
            };
    
            const updatedEntity = await EntityResolver.getInstance().updateEntity(entity._hid, newEntity, user);
            expect(updatedEntity.name).toBeUndefined();
            expect(updatedEntity.label).toBe("My new Entity");
        });
    });
    

});