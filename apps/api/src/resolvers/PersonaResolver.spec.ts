import { jest } from '@jest/globals';
import { SETUP_PERSONA_HID } from "herp-types";
import type { IPersona } from "../system/personas/Persona.js";
import ValidationError from "../system/schemas/ValidationError.js";
import PersonaResolver, { isAdminOnlyPersona } from "./PersonaResolver.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import PersonaService from "../system/personas/PersonaService.js";
import SocketService from "../api/websocket/SocketService.js";
import ViewService from "../system/views/ViewService.js";
import FormService from "../system/forms/FormService.js";
import MenuService from "../system/menu/MenuService.js";
import type { IBundle } from "../system/bundles/Bundle.js";
import type { IEntity } from "../system/entities/Entity.js";
import type { IMenu } from "../system/menu/Menu.js";
import { allReferenceValuesToString } from "../system/utils/helper.js";
import PermissionError from "../system/permissions/PermissionError.js";
import personaSystemConfiguration, { SystemMenusHid } from "../system/personas/PersonaSystemConfigurations.js";
import type User from "../system/user/User.js";
import PermissionService from "../system/permissions/PermissionService.js";
import _ from "lodash";
const { omit } = _;

/**
 * @file Tests of the PersonaResolver: listing, reading, creating and updating personas behind the
 * Persona permissions, and the admin area switch. The Administration and Setup personas show only
 * for an administrator or for a holder of the `Special` flag `ui, adminArea`, in the role editor's
 * shape or the flat shape `Special__ui__adminArea`. Both shapes are registered.
 */

// @ts-ignore
SocketService.getInstance = jest.fn().mockImplementation(() => { 
    return {getNamespace: () => ({emit: () => {}})}; 
});


describe("Test PersonaResolver", () => {

    const test = new TestSetup();

    let bundle: IBundle;
    let entity: IEntity;
    let menu: IMenu;
    let persona: IPersona;

    beforeAll(async () => {
        bundle = ConfigurationGenerator.bundles.bundle();
        entity = ConfigurationGenerator.entities.entity({bundle: bundle._hid.toString()});
        menu = ConfigurationGenerator.menus.menu(entity._hid.toString(), {bundle: bundle._hid.toString()});
        persona = ConfigurationGenerator.personas.persona(menu._hid.toString());
        test.addConfiguration(bundle);
        test.addConfiguration(entity);
        test.addConfiguration(menu);
        test.addConfiguration(persona);

        test.spy(SocketService.getInstance(), "getNamespace").mockImplementation(() => ({
            sendEvent: jest.fn(),
        }));

        // The built-in personas (Administration, Setup) must be registered before
        // SystemConfigurationService.init(), the same rule bootstrap follows.
        personaSystemConfiguration();
        
        await test.beforeAll();
        await PersonaService.getInstance().init();
        await ViewService.getInstance().init();
        await FormService.getInstance().init();
        await MenuService.getInstance().init();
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

    describe("isAdminOnlyPersona", () => {

        it("names Administration and Setup as the admin's areas", () => {
            expect(isAdminOnlyPersona("Persona.6391eb3bca5c6aff4902e155")).toBe(true);
            expect(isAdminOnlyPersona(SETUP_PERSONA_HID)).toBe(true);
        });

        it("leaves every other persona to the permission filter", () => {
            expect(isAdminOnlyPersona("Persona.6391ea3b2c579172bc2cc640")).toBe(false);
            expect(isAdminOnlyPersona("Persona.6ab0bc840d2cdb056e302723")).toBe(false);
        });
    });

    it('smoke test', () => {
        expect(PersonaResolver.getInstance()).toBeInstanceOf(PersonaResolver);
    });

    describe("getPersonas", () => {

        it("should get all Personas with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const personasList = await PersonaResolver.getInstance().getPersonas({user});
            expect(personasList.length).toBeGreaterThan(0);
        });
    
    
        it("should get no Personas without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Persona", ["read"], {type: "disallow"}),
            ]));

            expect.assertions(1);
            try {
                await PersonaResolver.getInstance().getPersonas({user});
            } catch (e) {
                expect(e).toBeInstanceOf(Error);
            }
        });
    });


    describe("admin area switch", () => {
        const adminOnlyHids = [SystemMenusHid.Admin.toString(), SETUP_PERSONA_HID];

        const adminAreaFlag = () => ContentGenerator.users.permission("Special", ["read"], {fields: ["ui", "adminArea"]});

        const createAdmin = (): User => test.createUser(ContentGenerator.users.user());
        const createFlagHolder = (): User => test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Persona", ["read"]),
            adminAreaFlag(),
        ]));
        const createNeither = (): User => test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Persona", ["read"]),
        ]));

        const listedHids = async (user: User): Promise<Array<string>> => {
            const list = await PersonaResolver.getInstance().getPersonas({user});
            return list.data.map((item) => String(item._hid));
        };

        it("registers the switch in both shapes, like content.createdFields", () => {
            PersonaResolver.getInstance();
            const registered = PermissionService.getInstance().getPermissions();
            const special = registered.filter((p) => p.schemaName === "Special" && _.isEqual(p.fields, ["ui", "adminArea"]));
            const flat = registered.filter((p) => p.schemaName === "Special__ui__adminArea");
            expect(special.map((p) => p.actions)).toEqual([["read"]]);
            expect(flat.map((p) => p.actions)).toEqual([["read"]]);
        });

        it("lists Administration and Setup for a holder of the flat flag an app manifest declares", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Persona", ["read"]),
                ContentGenerator.users.permission("Special__ui__adminArea", ["read"]),
            ]));
            const hids = await listedHids(user);
            expect(hids).toEqual(expect.arrayContaining(adminOnlyHids));
        });

        it("lists Administration and Setup for an administrator", async () => {
            const hids = await listedHids(createAdmin());
            expect(hids).toEqual(expect.arrayContaining(adminOnlyHids));
        });

        it("lists Administration and Setup for a holder of the admin area flag", async () => {
            const hids = await listedHids(createFlagHolder());
            expect(hids).toEqual(expect.arrayContaining(adminOnlyHids));
        });

        it("hides Administration and Setup from a user who is neither", async () => {
            const hids = await listedHids(createNeither());
            expect(hids).not.toContain(SystemMenusHid.Admin.toString());
            expect(hids).not.toContain(SETUP_PERSONA_HID);
            expect(hids).toContain(persona._hid.toString());
        });

        it("does not count a disallowed admin area flag", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Persona", ["read"]),
                ContentGenerator.users.permission("Special", ["read"], {type: "disallow", fields: ["ui", "adminArea"]}),
            ]));
            const hids = await listedHids(user);
            expect(hids).not.toContain(SystemMenusHid.Admin.toString());
        });

        it("reads Administration and Setup by id for an administrator and a flag holder", async () => {
            for (const user of [createAdmin(), createFlagHolder()]) {
                for (const hid of adminOnlyHids) {
                    const fetched = await PersonaResolver.getInstance().getPersonaById(hid, user);
                    expect(String(fetched?._hid)).toBe(hid);
                }
            }
        });

        it("reads no Administration and Setup by id for a user who is neither", async () => {
            const user = createNeither();
            for (const hid of adminOnlyHids) {
                expect(await PersonaResolver.getInstance().getPersonaById(hid, user)).toBeUndefined();
            }
            const own = await PersonaResolver.getInstance().getPersonaById(persona._hid.toString(), user);
            expect(own?.name).toBe(persona.name);
        });
    });


    describe("getPersona by ID", () => {
        it("should get a Persona with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Persona", ["read"]),
                ContentGenerator.users.permission("Content", ["all"]),
            ]));
            const fetchedPersona = await PersonaResolver.getInstance().getPersonaById(persona._hid.toString(), user);
            expect(fetchedPersona.name).toBe(persona.name);
        });
    

        it("should get no Personas without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Persona", ["read"], {type: "disallow"}),
            ]));

            expect.assertions(1);
            try {
                await PersonaResolver.getInstance().getPersonaById(persona._hid.toString(), user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });


        it("should not get a not existing Persona", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const fetchedPersona = await PersonaResolver.getInstance().getPersonaById("Persona.5e464570b8bb5fe826741c97", user);
            expect(fetchedPersona).toBeUndefined();
        });
    });

    describe("createPersona", () => {

        it("should create a Persona", async () => {
            const user = test.createUser(ContentGenerator.users.user());

            const newPersona: IPersona = {
                _hid: "Persona.60225da27a5b7d4bff0bf776",
                name: "my",
                label: "My Persona",
                type: "persona",
                bundle: bundle._hid.toString(),
                icon: "home",
                color: "primary",
                primaryMenu: "Menu.6058c25d2b7824c9382005c7",
            };
    
            const createdPersona = await PersonaResolver.getInstance().createPersona(newPersona, user);
    
            expect(
                omit(allReferenceValuesToString(createdPersona), ["_hid"])
            ).toMatchObject(
                omit({...newPersona, primaryMenu: MenuService.getInstance().getMenuById("Menu.6058c25d2b7824c9382005c7").cloneValues()}, ["_hid"])
            );
        });


        it("should create a partial Persona with permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Persona", ["create"], {type: "disallow", fields: ["description"]}),
                ContentGenerator.users.permission("Persona", ["all"]),
                ContentGenerator.users.permission("Bundle", ["all"]),
                ContentGenerator.users.permission("Menu", ["all"]),
            ]));

            const newPersona: IPersona = {
                name: "my2",
                label: "My Persona",
                type: "persona",
                description: "my description which should be cleared",
                bundle: bundle._hid.toString(),
                icon: "home",
                color: "primary",
                primaryMenu: "Menu.6058c25d2b7824c9382005c7",
            };
    
            const createdPersona = await PersonaResolver.getInstance().createPersona(newPersona, user);
    
            expect(createdPersona.name).toBe("my2");
            expect(createdPersona.label).toBe("My Persona");
            expect(createdPersona.description).toBeUndefined();
        });
      
      
        it("should not create a persona with a required field without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Persona", ["all"]),
                ContentGenerator.users.permission("Persona", ["all"], {type: "disallow", fields: ["name"]}),
            ]));

            const newPersona: IPersona = {
                name: "my",
                label: "My Persona",
                type: "persona",
                bundle: bundle._hid.toString(),
                icon: "home",
                color: "primary",
                primaryMenu: "Menu.6058c25d2b7824c9382005c7",
            };
    
            expect.assertions(1);

            try {
                await PersonaResolver.getInstance().createPersona(newPersona, user);
            } catch (e) {
                expect(e instanceof ValidationError).toBeTruthy();
            }
        });
        
    });



    describe("updatePersona", () => {

        it("should update a Persona", async () => {
            const user = test.createUser(ContentGenerator.users.user());

            const newPersona: IPersona = {
                name: "test",
                label: "My Persona",
                type: "persona",
                bundle: bundle._hid.toString(),
                icon: "home",
                color: "primary",
                primaryMenu: "Menu.6058c25d2b7824c9382005c7",
            };

            const updatedPersona = await PersonaResolver.getInstance().updatePersona(persona._hid.toString(), newPersona, user);
    
            expect(allReferenceValuesToString(updatedPersona)).toMatchObject({
                _hid: persona._hid,
                ...newPersona,
                primaryMenu: MenuService.getInstance().getMenuById("Menu.6058c25d2b7824c9382005c7").cloneValues(),
                name: persona.name,
                bundle: "Bundle.60225c7f7b6d3248e45a5f00", // no bundle switch allowed
            });
        });


        it("should update a partial Persona with permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Persona", ["update"], {type: "disallow", fields: ["label"]}),
                ContentGenerator.users.permission("Persona", ["all"]),
            ]));

            const newPersona: Partial<IPersona> = {
                label: "My new Persona",
                icon: "storage",
            };
    
            const updatedPersona = await PersonaResolver.getInstance().updatePersona(persona._hid.toString(), newPersona, user);
            expect(updatedPersona.name).toBe(persona.name);
            expect(updatedPersona.label).toBe("My Persona");
            expect(updatedPersona.icon).toBe("storage");
        });
      
      
        it("should update a persona with a required field without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Persona", ["all"], {type: "disallow", fields: ["name"]}),
                ContentGenerator.users.permission("Persona", ["all"]),
            ]));

            const newPersona: IPersona = {
                name: "my",
                label: "My new Persona",
                type: "persona",
                bundle: bundle._hid.toString(),
                icon: "home",
                color: "primary",
                primaryMenu: "Menu.6058c25d2b7824c9382005c7",
            };
    
            const updatedPersona = await PersonaResolver.getInstance().updatePersona(persona._hid.toString(), newPersona, user);
            expect(updatedPersona.name).toBeUndefined();
            expect(updatedPersona.label).toBe("My new Persona");
        });
        
    });
    

});