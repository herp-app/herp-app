import { jest } from '@jest/globals';
import { contentTypeOf, getHid } from "herp-types";
import type { IEntity } from "../system/entities/Entity.js";
import type { IBundle } from "../system/bundles/Bundle.js";
import ValidationError from "../system/schemas/ValidationError.js";
import EntityResolver from "./EntityResolver.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import SocketService from "../api/websocket/SocketService.js";
import PermissionError from "../system/permissions/PermissionError.js";

/**
 * @file Unit tests of EntityResolver: listing and reading entity configs (gated on the Entity
 * permission and on a content right — read, create or update — on the entity), creating and
 * updating them.
 */

// @ts-ignore
SocketService.getInstance = jest.fn().mockImplementation(() => { 
    return {getNamespace: () => ({emit: () => {}})}; 
});

describe("Test EntityResolver", () => {

    const test = new TestSetup();

    let entity: IEntity;
    let bundle: IBundle;
    /** The content permission schema of the test entity: reading its config requires read on it. */
    const contentSchema = () => contentTypeOf(bundle.name, entity.name);

    beforeAll(async () => {
        bundle = ConfigurationGenerator.bundles.bundle();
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
                ContentGenerator.users.permission(contentSchema(), ["read"]),
            ]));
            const entities = await EntityResolver.getInstance().getEntities({user});
            const entitiesList = entities.data.filter(item => item.bundle.toString() === entity.bundle.toString());
            expect(entitiesList.length).toBe(1);
        });


        // The gate once got the entity's hid as a HerpId instance, read no hid out of it and let
        // every Entity reader through.
        it("should leave out Entities whose content the user may not read", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Entity", ["read"]),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));
            const entities = await EntityResolver.getInstance().getEntities({user});
            const entitiesList = entities.data.filter(item => item.bundle.toString() === entity.bundle.toString());
            expect(entitiesList.length).toBe(0);
        });


        // A create-only ("submit") role fills a form of the entity and needs its structure.
        it("should list an Entity the user may only create records of", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Entity", ["read"]),
                ContentGenerator.users.permission("Bundle", ["read"]),
                ContentGenerator.users.permission(contentSchema(), ["create"]),
            ]));
            const entities = await EntityResolver.getInstance().getEntities({user});
            const entitiesList = entities.data.filter(item => item.bundle.toString() === entity.bundle.toString());
            expect(entitiesList.map(item => item.name)).toEqual([entity.name]);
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
                ContentGenerator.users.permission(contentSchema(), ["read"]),
            ]));
            const fetchedEntity = await EntityResolver.getInstance().getEntityById(entity._hid.toString(), user);
            expect(fetchedEntity.name).toBe(entity.name);
        });


        it("should refuse an Entity whose content the user may not read", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Entity", ["read"]),
            ]));
            await expect(EntityResolver.getInstance().getEntityById(entity._hid.toString(), user))
                .rejects.toBeInstanceOf(PermissionError);
        });


        it("should get the Entity for a user who may only create or only update its records", async () => {
            for (const action of ["create", "update"]) {
                const user = test.createUser(ContentGenerator.users.user([
                    ContentGenerator.users.permission("Entity", ["read"]),
                    ContentGenerator.users.permission(contentSchema(), [action]),
                ]));
                const byId = await EntityResolver.getInstance().getEntityById(entity._hid.toString(), user);
                const byName = await EntityResolver.getInstance().getEntityByBundleByName(bundle.name, entity.name, user);
                expect([action, byId?.name, byName?.name]).toEqual([action, entity.name, entity.name]);
            }
        });


        it("should refuse the Entity with a content right other than read, create or update", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Entity", ["read"]),
                ContentGenerator.users.permission(contentSchema(), ["delete"]),
            ]));
            await expect(EntityResolver.getInstance().getEntityById(entity._hid.toString(), user))
                .rejects.toBeInstanceOf(PermissionError);
            await expect(EntityResolver.getInstance().getEntityByBundleByName(bundle.name, entity.name, user))
                .rejects.toBeInstanceOf(PermissionError);
        });
    
    
        it("should get no Entities without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__system__user", ["read"]),
            ]));

            expect.assertions(1);
            try {
                await EntityResolver.getInstance().getEntityById(entity._hid.toString(), user);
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

            // The created entity holds each field as its hid. The input is not changed by the create.
            const fieldsAsHids = Object.fromEntries(Object.entries(newEntity.fields).map(([key, field]) => [key, getHid(field)]));
            expect(createdEntity).toEqual(JSON.parse(JSON.stringify({ ...newEntity, fields: fieldsAsHids })));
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

            const updatedEntity = await EntityResolver.getInstance().updateEntity(entity._hid.toString(), updateEntity, user);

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
    
            const updatedEntity = await EntityResolver.getInstance().updateEntity(entity._hid.toString(), newEntity, user);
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
    
            const updatedEntity = await EntityResolver.getInstance().updateEntity(entity._hid.toString(), newEntity, user);
            expect(updatedEntity.name).toBeUndefined();
            expect(updatedEntity.label).toBe("My new Entity");
        });
    });
    

});