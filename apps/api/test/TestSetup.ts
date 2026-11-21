import { jest } from '@jest/globals';
import SystemConfigurationService from "../src/system/configurations/SystemConfigurationService.js";
import ConfigurationService from "../src/system/configurations/ConfigurationService.js";
import BundleService from "../src/system/bundles/BundleService.js";
import ConfigurationDAO from "../src/system/configurations/ConfigurationDAO.js";
import EntityService from "../src/system/entities/EntityService.js";
import FieldService from "../src/system/fields/FieldService.js";
import type { IValues } from "../src/system/fields/BaseCollection.js";
import { MongoMemoryServer } from 'mongodb-memory-server';
import MongoAdapter from "../src/adapters/MongoAdapter.js";
import Mongoose from 'mongoose';
import ContentService from "../src/system/content/ContentService.js";
import User from "../src/system/user/User.js";
import type { IUser } from "../src/system/user/User.js";
import  "../src/system/content/ContentSchema.js";
import Role from "../src/system/user/Role.js";
import type { IRole } from "../src/system/user/Role.js";
import contentSystemConfiguration from "../src/system/content/ContentSystemConfigurations.js";
import layoutSystemConfiguration from "../src/system/layout/LayoutSystemConfigurations.js";
import userSystemConfiguration from "../src/system/user/UserSystemConfigurations.js";
import roleSystemConfiguration from "../src/system/user/RoleSystemConfigurations.js";
import tenantSystemConfiguration from "../src/system/configurations/TenantSystemConfigurations.js";
import versionSystemConfiguration from "../src/system/versions/VersionSystemConfigurations.js";
import commentSystemConfiguration from "../src/system/comments/CommentSystemConfigurations.js";
import notificationSystemConfiguration from "../src/system/notifications/NotificationSystemConfigurations.js";
import workflowTaskSystemConfiguration from "../src/system/workflows/tasks/WorkflowTaskSystemConfigurations.js";
import filterSystemConfiguration from "../src/system/filters/FilterSystemConfigurations.js";
import userApiKeysSystemConfiguration from "../src/system/user/UserApiKeysSystemConfigurations.js";
import assetSystemConfiguration from "../src/system/assets/AssetSystemConfigurations.js";
import assetTypeSystemConfiguration from "../src/system/assetTypes/AssetTypeSystemConfigurations.js";
import AssetTypeService from "../src/system/assetTypes/AssetTypeService.js";
import FieldWidgetService from "../src/system/fieldWidgets/FieldWidgetService.js";
import FieldWidgetTypeService from "../src/system/fieldWidgets/FieldWidgetTypeService.js";
import MigrationService from "../src/system/migrations/MigrationService.js";
import ConfigTypeRegistry from "../src/system/configTypes/ConfigTypeRegistry.js";
import chalk from 'chalk';
// Legacy @types/jest helper types — the @jest/globals import above shadows
// the global `jest` types namespace in this module.
import type { FunctionPropertyNames, SpyInstance } from "./jestTypes.js";

/**
 * @file TestSetup boots a minimal system for a spec the way bootstrap does: configuration DAO,
 * migrations and (unless enabled) the MongoAdapter mocked, the system configurations seeded, the
 * schema classes of the registered config types loaded, and the structural services initialised.
 */

export default class TestSetup {

    mocks: {[key: string]: {[key: string]: SpyInstance}} = {};
    configurations: Array<IValues> = [];

    // Setting variables
    private _initiated: boolean = false;
    private _disabledSystemConfigurations: boolean = false;
    private _enabledMongoAdapter: boolean = false;

    // Storage variables
    private _mongoServer: MongoMemoryServer;

    private _isInitiated() {
        if (this._initiated) {
            var callerName  = (new Error().stack).split('at ')[2].split(' ')[0];
            console.log(`ERROR: Your method ${callerName} is called after TestSetup was called. This will not take effect.`);
        }
    }

    // helper in this class

    /**
     * Creates a jest spy on a method and stores the spy in testSetup mocks.
     *
     * @template T
     * @template M
     * @param {T} instance
     * @param {M} method
     * @return {*}  {jest.SpyInstance}
     * @memberof TestSetup
     */
    spy<T extends {}, M extends FunctionPropertyNames<Required<T>>>(instance: T, method: M): SpyInstance {
        const module = instance.constructor.name;
        if (!this.mocks.hasOwnProperty(module)) {
            this.mocks[module] = {};
        }
        return this.mocks[String(module)][String(method)] =  jest.spyOn(instance, method);
    }


    /**
     * add a configuration to load with test setup boot.
     *
     * @param {IValues} newConfiguration
     * @memberof TestSetup
     */
    public addConfiguration(newConfiguration: IValues) {
        this._isInitiated();
        this.configurations.push(newConfiguration);
    }

    
    public createUser(user: IUser): User {
        if (!this._initiated) {
            console.log("This method " + chalk.bold("createUser") + " can only called after test setup initialization via beforeAll");
            return;
        }

        // setup user stuff
        if (this._disabledSystemConfigurations) {
            console.log(chalk.red(`The system configurations are disabled in this test setup. No User can be created`));
        }

        return new User(user, ContentService.getInstance().getContentSchemaByName("system", "users"));
    }

    public createRole(role: IRole): Role {
        if (!this._initiated) {
            console.log("This method " + chalk.bold("createRole") + " can only called after test setup initialization via beforeAll");
            return;
        }

        // setup user stuff
        if (this._disabledSystemConfigurations) {
            console.log(chalk.red(`The system configurations are disabled in this test setup. No User can be created`));
        }

        return new Role(role, ContentService.getInstance().getContentSchemaByName("system", "roles"));
    }


    // TEST HOOKS
        
    /**
     * beforeAll test hook - has to be called in the tests beforeAll() method to setup the test
     *
     * @memberof TestSetup
     */
    async beforeAll() {
        // BOOT A MINIMAL SYSTEM
        this._initiated = true;

        // Disable ConfigurationDao to prevent saving configuration files to test system
        this.spy(ConfigurationDAO.getInstance(), "set");
        this.mocks?.ConfigurationDAO?.set?.mockImplementation(async () => {});

        // Mock MigrationService to avoid file system access in tests
        this.spy(MigrationService.getInstance(), "createAndApplyMigration");
        this.mocks?.MigrationService?.createAndApplyMigration?.mockImplementation(async () => {});
        
        
        // Disable configurations from configuration files.
        this.spy(ConfigurationService.getInstance(), "getConfigurationsByType");
        this.mocks?.ConfigurationService?.getConfigurationsByType?.mockImplementation(async type => this.configurations.filter(item => item.type === type));



        // Mock complete MongoAdapter
        if (!this._enabledMongoAdapter) {
            this.spy(MongoAdapter.getInstance(), "findDocumentById");
            this.spy(MongoAdapter.getInstance(), "findDocuments");
            this.spy(MongoAdapter.getInstance(), "createSchema");
            this.spy(MongoAdapter.getInstance(), "createDocument");
            this.spy(MongoAdapter.getInstance(), "updateDocumentById");
            this.spy(MongoAdapter.getInstance(), "deleteDocumentById");
            this.spy(MongoAdapter.getInstance(), "countDocuments");

            this.mocks.MongoAdapter.createSchema.mockImplementation(() => {});
            this.mocks.MongoAdapter.createDocument.mockImplementation((collection, baseCollection) => Promise.resolve(baseCollection.values));
            this.mocks.MongoAdapter.updateDocumentById.mockImplementation((collectionName, id, baseCollection) => Promise.resolve(baseCollection.values));
        }

        // normal boot sequence
        
        SystemConfigurationService.getInstance();
        // Disable system configuration excluding user and roles and entity fields
        if (!this._disabledSystemConfigurations) {
            contentSystemConfiguration();
            layoutSystemConfiguration();
            userSystemConfiguration();
            roleSystemConfiguration();
            tenantSystemConfiguration();
            versionSystemConfiguration();
            commentSystemConfiguration();
            notificationSystemConfiguration();
            workflowTaskSystemConfiguration();
            filterSystemConfiguration();
            userApiKeysSystemConfiguration();
            // The asset plane, the same way bootstrap seeds it — the app icon intake stores
            // an Image asset at install, and its schema has to exist here like everywhere.
            assetSystemConfiguration();
            assetTypeSystemConfiguration();
        }
        await SystemConfigurationService.getInstance().init();
        // The registered config types' schema classes, before any service asks SchemaService for
        // one: SchemaService answers a registered type only after this.
        await ConfigTypeRegistry.getInstance().loadRuntime();

        
        if (!this._disabledSystemConfigurations) {
            // Lists precede the field registry, like bootstrap: enumeration fields with
            // options.itemsSource resolve their items from ListService at construction.
            // Imported lazily: jestPrime evaluates this file before every spec, and a static
            // import would bake the real ConfigurationService into ListService for specs
            // that mock it via unstable_mockModule.
            const { default: ListService } = await import("../src/system/lists/ListService.js");
            await ListService.getInstance().init();
            await FieldService.getInstance().init();
            await BundleService.getInstance().init();
            await FieldWidgetTypeService.getInstance().init();
            await FieldWidgetService.getInstance().init();
            await EntityService.getInstance().init();
            await ContentService.getInstance().init();
            await AssetTypeService.getInstance().init();
        }


        
    }
    
    /**
     * beforeEach test hook - has to be called in the tests beforeEach() method to setup the test
     *
     * @memberof TestSetup
     */
    async beforeEach() {
        
    }
    

    /**
     * afterEach test hook - has to be called in the tests afterEach() method to reset the test mocks
     *
     * @memberof TestSetup
     */
    async afterEach() {
        if (this._mongoServer) {
            await Mongoose.connection.dropDatabase();
        }
        // Clear all mocks
        for (const [, methodMocks] of Object.entries(this.mocks)) {
            for (const [, mock] of Object.entries(methodMocks)) {
                mock.mockClear();
            }
        }
    }


    /**
     * afterAll test hook - has to be called in the tests afterAll() method to clear the test mocks
     *
     * @memberof TestSetup
     */
    async afterAll() {
        // Cleanup everything
        for (const [, methodMocks] of Object.entries(this.mocks)) {
            for (const [, mock] of Object.entries(methodMocks)) {
                mock.mockRestore();
            }
        }

        if (this._mongoServer) {
            await Mongoose.disconnect();
            await this._mongoServer.stop();
        }
    }
    


    // TEST SETUP CONFIGURATION METHODS

    /**
     * Disables the loading of the system configuration. Has to be called before calling the beforeAll hook.
     * It still loads the user related entities and fields but no other system configuration.
     *
     * @memberof TestSetup
     */
    disableSystemConfigurations() {
        this._isInitiated();
        this._disabledSystemConfigurations = true;
    }


    /**
     * enables the MongoMemoryServer to make real requests in a test.
     *
     * @memberof TestSetup
     */
    async enableMongoAdapter() {
        this._isInitiated();
        this._mongoServer = await MongoMemoryServer.create();
        const connectionString = await this._mongoServer.getUri();
        const mongoAdapter = MongoAdapter.getInstance();
        await mongoAdapter.init({ main: connectionString });
        await Mongoose.connect(connectionString);
        this._enabledMongoAdapter = true;
    }

    enableFileAdapter() {
        this._isInitiated();
    }

}