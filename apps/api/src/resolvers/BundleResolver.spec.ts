import { jest } from '@jest/globals';
import ContentGenerator from "../../test/ContentGenerator.js";
import SocketService from "../api/websocket/SocketService.js";
import type { IBundle } from "../system/bundles/Bundle.js";
import BundleService from "../system/bundles/BundleService.js";
import ConfigurationDAO from "../system/configurations/ConfigurationDAO.js";
import ConfigurationService from "../system/configurations/ConfigurationService.js";
import SystemConfigurationService from "../system/configurations/SystemConfigurationService.js";
import ContentSchema from "../system/content/ContentSchema.js";
import ContentService from "../system/content/ContentService.js";
import EventLogService from "../system/eventLogs/EventLogService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import ValidationError from "../system/schemas/ValidationError.js";
import Role from "../system/user/Role.js";
import User from "../system/user/User.js";
import BundleResolver from "./BundleResolver.js";
import contentSystemConfiguration from "../system/content/ContentSystemConfigurations.js";
import FieldService from "../system/fields/FieldService.js";
import ConfigTypeRegistry from "../system/configTypes/ConfigTypeRegistry.js";

/**
 * @file BundleResolver: reading, creating and updating bundles under the permissions of the user.
 * Bundle is a registered config type, so SchemaService answers it only once the registry has loaded
 * its schema classes.
 */

// @ts-ignore
SocketService.getInstance = jest.fn().mockImplementation(() => {
    return {getNamespace: () => ({emit: () => {}})};
});

// Mock EventLogService to avoid EventLogSchema needing FieldService bootstrapped
jest.spyOn(EventLogService.getInstance(), "emit").mockImplementation(() => {});


describe("Test BundleResolver", () => {

    SystemConfigurationService.getInstance();
    const bundleResolver = BundleResolver.getInstance();
    
    const bundles: Array<IBundle> = [
        {
            _hid: "Bundle.60225c7f7b6d3248e45a5f00",
            type: "bundle",
            name: "system",
            label: "System Bundle",
            description: "Main functionality for herp",
            icon: "person",
        },
        {
            _hid: "Bundle.5e464570b8bb5fe826741c97",
            label: "Test",
            name: "test",
            type: "bundle",
        }
    ];
    const configurationServiceMock = jest.spyOn(ConfigurationService.getInstance(), "getConfigurationsByType");
    configurationServiceMock.mockImplementation(async () => (bundles));
    const configurationDAOMock = jest.spyOn(ConfigurationDAO.getInstance(), "set").mockImplementation(async item => {}); 


    const contents: Array<ContentSchema> = ContentService.getInstance().getContentSchemas();
    const userSchema = contents.find((item) => item.bundle === "system" && item.entity === "users");
    const roleSchema = contents.find((item) => item.bundle === "system" && item.entity === "roles");

    const socketServiceGetNamespaceMock = jest.spyOn(SocketService.getInstance(), "getNamespace");
    socketServiceGetNamespaceMock.mockImplementation(() => ({
        sendEvent: jest.fn(),
    } as unknown as ReturnType<SocketService["getNamespace"]>));

    let user: User;

    beforeAll(async () => {
        contentSystemConfiguration();
        configurationServiceMock.mockResolvedValueOnce([]);
        await FieldService.getInstance().init();
        await ConfigTypeRegistry.getInstance().loadRuntime();
        await BundleService.getInstance().init();

        user = new User({
            email: "me@example.com",
            password: "mypasswd",
            realName: "John Doe",
            username: "johnDoe",
            language: "de",
            roles: [("myRole")],
        }, userSchema);
    });


    it('smoke test', () => {
        expect(BundleResolver.getInstance()).toBeInstanceOf(BundleResolver);
    });

    describe("getBundles", () => {

        it("should get all Bundles with permission", async () => {
            jest.spyOn(user, "getRoles").mockImplementationOnce(async () => (
                [new Role({
                    title: "User Role",
                    permissions: [
                        ContentGenerator.users.permission("Bundle", ["read"]),
                    ],
                    type: "custom",
                }, roleSchema)
                ]
            ));
    
            const bundlesList = await bundleResolver.getBundles({user});
    
            expect(bundlesList.length).toBeGreaterThan(0);
        });
    
    
        it("should get no Bundles without permission", async () => {
            jest.spyOn(user, "getRoles").mockImplementationOnce(async () => (
                [new Role({
                    title: "User Role",
                    permissions: [
                        ContentGenerator.users.permission("Content__system__user", ["read"]),
                    ],
                    type: "custom",
                }, roleSchema)
                ]
            ));
    
            expect.assertions(1);
            try {
                const bundlesList = await bundleResolver.getBundles({user});
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });


    describe("getBundle by ID", () => {
        it("should get a Bundle with permission", async () => {
            jest.spyOn(user, "getRoles").mockImplementationOnce(async () => (
                [new Role({
                    title: "User Role",
                    permissions: [
                        ContentGenerator.users.permission("Bundle", ["read"]),
                    ],
                    type: "custom",
                }, roleSchema)
                ]
            ));
            const bundle = await bundleResolver.getBundleById("Bundle.5e464570b8bb5fe826741c97", user);
    
            expect(bundle.name).toBe("test");
        });
    
    
        it("should get no Bundles without permission", async () => {
            jest.spyOn(user, "getRoles").mockImplementationOnce(async () => (
                [new Role({
                    title: "User Role",
                    permissions: [
                        ContentGenerator.users.permission("Content__system__user", ["read"]),
                    ],
                    type: "custom",
                }, roleSchema)
                ]
            ));
    
            expect.assertions(1);
            try {
                const bundle = await bundleResolver.getBundleById("Bundle.5e464570b8bb5fe826741c97", user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });

    describe("createBundle", () => {
        // const bundleServiceMock = jest.spyOn(BundleService.getInstance(), "setBundle");

        it("should create a Bundle", async () => {
            jest.spyOn(user, "getRoles").mockImplementationOnce(async () => (
                [new Role({
                    title: "User Role",
                    permissions: [
                        ContentGenerator.users.permission("Bundle", ["all"]),
                    ],
                    type: "custom",
                }, roleSchema)
                ]
            ));

            const newBundle: IBundle = {
                name: "my",
                label: "My Bundle",
                type: "bundle",
                description: "Its my own bundle",
            };
    
            let bundle = await bundleResolver.createBundle(newBundle, user);
            delete bundle._hid;
            
            expect(bundle).toStrictEqual(newBundle);
        });


        it("should create a partial Bundle with permissions", async () => {
            jest.spyOn(user, "getRoles").mockImplementationOnce(async () => (
                [new Role({
                    title: "User Role",
                    permissions: [
                        ContentGenerator.users.permission("Bundle", ["create"], {type: "disallow", fields: ["description"]}),
                        ContentGenerator.users.permission("Bundle", ["all"]),
                    ],
                    type: "custom",
                }, roleSchema)
                ]
            ));

            const newBundle: IBundle = {
                name: "my2",
                label: "My Bundle",
                type: "bundle",
                description: "my description witch should be cleared",
            };
    
            const bundle = await bundleResolver.createBundle(newBundle, user);
    
            expect(bundle.name).toBe("my2");
            expect(bundle.label).toBe("My Bundle");
            expect(bundle.description).toBeUndefined();
        });
      
      
        it("should not create a bundle with a required field without permission", async () => {
            jest.spyOn(user, "getRoles").mockImplementationOnce(async () => (
                [new Role({
                    title: "User Role",
                    permissions: [
                        ContentGenerator.users.permission("Bundle", ["all"]),
                        ContentGenerator.users.permission("Bundle", ["all"], {type: "disallow", fields: ["name"]}),
                    ],
                    type: "custom",
                }, roleSchema)
                ]
            ));

            const newBundle: IBundle = {
                name: "my",
                label: "My Bundle",
                type: "bundle",
            };
    
            expect.assertions(1);

            try {
                await bundleResolver.createBundle(newBundle, user);
            } catch (e) {
                expect(e instanceof ValidationError).toBeTruthy();
            }
        });
        
    });



    describe("updateBundle", () => {

        it("should update a Bundle", async () => {
            jest.spyOn(user, "getRoles").mockImplementationOnce(async () => (
                [new Role({
                    title: "User Role",
                    permissions: [
                        ContentGenerator.users.permission("Bundle", ["all"]),
                    ],
                    type: "custom",
                }, roleSchema)
                ]
            ));

            const newBundle: IBundle = {
                name: "test",
                label: "My Bundle",
                type: "bundle",
            };

            const bundle = await bundleResolver.updateBundle("Bundle.5e464570b8bb5fe826741c97", newBundle, user);
    
            expect(bundle).toStrictEqual({
                _hid: "Bundle.5e464570b8bb5fe826741c97",
                ...newBundle
            });
        });


        it("should update a partial Bundle with permissions", async () => {
            jest.spyOn(user, "getRoles").mockImplementationOnce(async () => (
                [new Role({
                    title: "User Role",
                    permissions: [
                        ContentGenerator.users.permission("Bundle", ["update"], {type: "disallow", fields: ["label"]}),
                        ContentGenerator.users.permission("Bundle", ["all"]),
                    ],
                    type: "custom",
                }, roleSchema)
                ]
            ));

            const newBundle: Partial<IBundle> = {
                label: "My new Bundle",
                description: "my description",
            };
    
            const bundle = await bundleResolver.updateBundle("Bundle.5e464570b8bb5fe826741c97", newBundle, user);
            expect(bundle.name).toBe("test");
            expect(bundle.label).toBe("My Bundle");
            expect(bundle.description).toBe("my description");
        });
      
      
        it("should update a bundle with a required field without permission", async () => {
            jest.spyOn(user, "getRoles").mockImplementationOnce(async () => (
                [new Role({
                    title: "User Role",
                    permissions: [
                        ContentGenerator.users.permission("Bundle", ["all"]),
                        ContentGenerator.users.permission("Bundle", ["all"], {type: "disallow", fields: ["name"]}),
                    ],
                    type: "custom",
                }, roleSchema)
                ]
            ));

            const newBundle: IBundle = {
                name: "my",
                label: "My new Bundle",
                type: "bundle",
            };
    
            const bundle = await bundleResolver.updateBundle("Bundle.5e464570b8bb5fe826741c97", newBundle, user);
            expect(bundle.name).toBeUndefined();
            expect(bundle.label).toBe("My new Bundle");
        });
        
    });
    



});