import { jest } from '@jest/globals';
import type { IMigrationOperation } from 'herp-types';
import Entity from "./Entity.js";
import type { IEntity } from "./Entity.js";
import EntityService from "./EntityService.js";
import _ from 'lodash';
import TestSetup from "../../../test/TestSetup.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import FilterService from "../filters/FilterService.js";
import EntitySchema from "./EntitySchema.js";
import ContentService from "../content/ContentService.js";

// @ts-ignore 
const entityServiceInstance = EntityService.getInstance = jest.fn().mockImplementation(() => { return new EntityService(); });

describe("Entity Service Tests", () => {

    const test = new TestSetup();

    const bundle = ConfigurationGenerator.bundles.bundle();
    const bundleSpecial = ConfigurationGenerator.bundles.bundle({name: "special"});
    const entities: Array<IEntity> = [
        ConfigurationGenerator.entities.entity({name: "entityName1", bundle: bundle._hid.toString()}),
        ConfigurationGenerator.entities.entity({name: "entityName2", bundle: bundle._hid.toString()}),
    ];

    test.addConfiguration(bundle);
    test.addConfiguration(bundleSpecial);


    beforeAll(async () => {
        await test.beforeAll();
        test.spy(SystemConfigurationService.getInstance() , "getConfigurationsByType");
        jest.spyOn(ContentService.prototype, "refreshSchema").mockResolvedValue(undefined);
    });

    beforeEach(() => {
        test.beforeEach();
    });

    afterEach(() => {
        test.afterEach();
    });

    afterAll(async () => {
        entityServiceInstance.mockRestore();
        test.afterAll();
    });

    it('smoke test', () => {
        expect(EntityService.getInstance()).toBeInstanceOf(EntityService);
    });

    it("should load all entities", async () => {
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementation(async () => (entities));
        const entityService = EntityService.getInstance();

        await entityService.init();
        const entitiesList = entityService.getEntities().data.filter(entry => entry.bundle.toString() !== "Bundle.60225c7f7b6d3248e45a5f00");

        expect(entitiesList).toHaveLength(2);
        expect(entitiesList[0]).toBeInstanceOf(Entity);
        expect(entitiesList[0].name).toEqual(entities[0].name);
    });

    it("should load all entities and save entities without _hid", async () => {

        let myEntities = _.cloneDeep(entities);
        delete myEntities[0]._hid;
        delete myEntities[1]._hid;

        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(async () => (myEntities));
        const entityService = EntityService.getInstance();
        await entityService.init();
        const entitiesList = entityService.getEntities().data.filter(entry => entry.bundle.toString() !== "Bundle.60225c7f7b6d3248e45a5f00");
        expect(entitiesList).toHaveLength(2);
        expect(entitiesList[0]).toBeInstanceOf(Entity);
        expect(entitiesList[0].label).toEqual(entities[0].label);
        expect(test.mocks.ConfigurationDAO.set).toHaveBeenCalledTimes(2);
    });

    it("should limit and skip entities", async () => {
        const newEntities = [
            ConfigurationGenerator.entities.entity({name: "entityName3"}),
            ConfigurationGenerator.entities.entity({name: "entityName4"}),
            ConfigurationGenerator.entities.entity({name: "entityName5"}),
        ];
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(async () => ([
            ...entities,
           ...newEntities,
        ]));
        test.mocks.SystemConfigurationService.getConfigurationsByType.mockImplementationOnce(() => ([]));

        const entityService = EntityService.getInstance();
        await entityService.init();

        const result = entityService.getEntities({limit: 3, skip: 2});
        expect(result.length).toBe(5);
        expect(result.data).toHaveLength(3);
        expect(result.data[0].name).toBe(newEntities[0].name);
        expect(result.data[1].name).toBe(newEntities[1].name);
        expect(result.data[2].name).toBe(newEntities[2].name);
    });


    it("should filter all entities", async () => {
        
        const customs = [
            ConfigurationGenerator.entities.entity({bundle: bundleSpecial._hid.toString()}),
            ConfigurationGenerator.entities.entity({bundle: bundleSpecial._hid.toString()}),
        ];
        
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(async () => ([
            ConfigurationGenerator.entities.entity({name: "newName1"}),
            ...customs,
            ...entities,
            ConfigurationGenerator.entities.entity({name: "newName2"}),
            ConfigurationGenerator.entities.entity({name: "newName3"}),
            ConfigurationGenerator.entities.entity({name: "newName4"}),
        ]));
        test.mocks.SystemConfigurationService.getConfigurationsByType.mockImplementationOnce(() => ([]));

        const entityService = EntityService.getInstance();
        await entityService.init();

        const filter = FilterService.getInstance().getFilterSchema(new EntitySchema()).build({fields: {bundle: {$eq: bundleSpecial._hid.toString()}}});

        const result = entityService.getEntities({filter});
        expect(result.length).toBe(2);
        expect(result.data).toHaveLength(2);
        expect(result.data[0].name).toBe(customs[0].name);
        expect(result.data[1].name).toBe(customs[1].name);
    });


    it("should update a entity duplicate", async () => {
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(async () => ([
            entities[0],
            {
                ...entities[0],
                label: "Entity Foobar",
                description: "Have a drink at foo bar",
            }
        ]));
        const entityService = EntityService.getInstance();
        await entityService.init();
        const entitiesList = entityService.getEntities().data.filter(entry => entry.bundle.toString() !== "Bundle.60225c7f7b6d3248e45a5f00");
        expect(entitiesList).toHaveLength(1);
        expect(entitiesList[0].label).toEqual("Entity Foobar");
        expect(entitiesList[0].description).toEqual("Have a drink at foo bar");
    });


    it("should return all entities", async () => {
        const entityService = EntityService.getInstance();
        await entityService.init();

        expect(entityService.getEntities().data.filter(entry => entry.bundle.toString() !== "Bundle.60225c7f7b6d3248e45a5f00")).toHaveLength(2);
    });


    it("should return a specific entity", async () => {
        const entityService = EntityService.getInstance();
        await entityService.init();
        const entity = entityService.getEntityById(entities[0]._hid as string);
        expect(entity.name).toBe(entities[0].name);
    });


    it("should return undefined of a not existing specific entity", async () => {
        const entityService = EntityService.getInstance();
        await entityService.init();
        const entity = entityService.getEntityById("BaseCollection.5e464570b8bb5fe826741c97");
        expect(entity).toBeUndefined();
    });


    it("should create an entity", async () => {
        const entityService = EntityService.getInstance();
        await entityService.init();

        const newEntity = await entityService.createEntity({
            label: "Foo2",
            name: "foo2",
            bundle: bundle._hid.toString(),
            type: "entity",
            fields: {
                text: ("Field__string.6075a0dfae814b8a7ea7cbe1")
            }
        });

        const entitiesList = entityService.getEntities().data.filter(entry => entry.bundle.toString() !== "Bundle.60225c7f7b6d3248e45a5f00");
        expect(newEntity.name).toBe("foo2");
        expect(newEntity).toHaveProperty("_hid");
        expect(entitiesList).toHaveLength(3);
        expect(entitiesList[2].label).toEqual("Foo2");
    });


    it("should not create an existing entity", async () => {
        const entityService = EntityService.getInstance();
        await entityService.init();

        expect.assertions(1);

        try {
            await entityService.createEntity({
                ...entities[0],
                _hid: undefined,
            });
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });


    it("should update a entity", async () => {
        const entityService = EntityService.getInstance();
        await entityService.init();

        const newEntity = await entityService.updateEntity(
            entities[1]._hid as string, 
            {
                label: "BarBar",
                name: "entityBar",
                type: "entity",
                bundle: "myEntity",
                fields: {
                    text: ("Field__string.6075a0dfae814b8a7ea7cbe1")
                }
            }
        );

        const entitiesList = entityService.getEntities().data.filter(entry => entry.bundle.toString() !== "Bundle.60225c7f7b6d3248e45a5f00");

        expect(newEntity.label).toBe("BarBar");
        expect(newEntity).toHaveProperty("_hid");
        expect(entitiesList).toHaveLength(2);
        expect(entitiesList[1].label).toEqual("BarBar");
    });


    it("should write a label-only change through a migration, not past it", async () => {
        const entityService = EntityService.getInstance();
        await entityService.init();
        test.mocks.MigrationService.createAndApplyMigration.mockClear();

        await entityService.updateEntity(
            entities[0]._hid as string,
            { ...entities[0], label: "Renamed" },
        );

        // Every configuration change travels as an operation: MigrationService is the only emitter of
        // the change events the web refetches on, so a write past it would leave the UI on stale data.
        const calls = test.mocks.MigrationService.createAndApplyMigration.mock.calls as Array<[string, string, string, Array<IMigrationOperation>]>;
        expect(calls).toHaveLength(1);
        const [operation] = calls[0][3];
        expect(operation.action).toBe("ensureEntity");
        expect(operation.params).toEqual(expect.objectContaining({
            name: entities[0].name,
            label: "Renamed",
            _hid: entities[0]._hid,
        }));
        // The fields map is the field operations' business — this one carries none.
        expect(operation.params).not.toHaveProperty("fields");
    });


    it("should not update a not existing entity", async () => {
        const entityService = EntityService.getInstance();
        await entityService.init();

        expect.assertions(1);

        try {
            await entityService.updateEntity(
                "Entity.5e46457051e6aab371ec6688",
                {
                    label: "Foo",
                    name: "entityFoo",
                    type: "entity",
                    bundle: "myEntity",
                    fields: {
                        text: ("Field__string.6075a0dfae814b8a7ea7cbe1"),
                    }
                }
            );
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });
    
    
});