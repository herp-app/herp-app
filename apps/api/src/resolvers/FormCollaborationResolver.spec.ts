import { jest } from '@jest/globals';
import { contentTypeOf, hidHex, toHid } from "herp-types";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import FormService from "../system/forms/FormService.js";
import LayoutService from "../system/layout/LayoutService.js";
import FormCollaborationResolver from "./FormCollaborationResolver.js";
import FormCollaborationService from "../system/formsCollaboration/FormCollaborationService.js";
import EventLogService from "../system/eventLogs/EventLogService.js";
import HerpId from "../system/utils/idProvider/IdProvider.js";
import type { IForm } from "../system/forms/Form.js";
import type { IEventLog } from "../system/eventLogs/EventLog.js";
import type Content from "../system/content/Content.js";
import ContentService from "../system/content/ContentService.js";
import EventLogResolver from "./EventLogResolver.js";
import PermissionError from "../system/permissions/PermissionError.js";

/**
 * @file Tests of FormCollaborationResolver. They cover joining, creating, reading and changing shared
 * form rooms, their permissions and events, the room lists of an entity, rooms of their own for
 * viewers of guarded or unreadable records, and an app acting as the user, which never takes over
 * the user's own seat.
 */

/** The room ids the resolver lists: the `data` of its list response, whose `length` must agree. */
async function listRoomIds(params: Parameters<FormCollaborationResolver["getCollaborationsIdsByBundleAndEntityNames"]>[0]): Promise<string[]> {
    const listed = await FormCollaborationResolver.getInstance().getCollaborationsIdsByBundleAndEntityNames(params);
    expect(listed.length).toBe(listed.data.length);
    return listed.data;
}


/**
 * The fixture form edits users, so its rooms are rooms of an identity form: a viewer who is not
 * privileged for users works in a room of their own (see FormCollaborationResolver.getCollaboration).
 * The shared-room mechanics tested here run as a holder of the delegable identity permission.
 */
const IDENTITY_MANAGER = ContentGenerator.users.permission("System__identity", ["manage"]);

describe("FormCollaborationResolver", () => {

    const test = new TestSetup();

    let form: IForm;
    /** A form of an unguarded test entity. */
    let entityForm: IForm;
    const entity = ConfigurationGenerator.entities.entity();

    beforeAll(async () => {
        test.addConfiguration(entity);

        await test.beforeAll();

        form = ConfigurationGenerator.forms.user();
        test.configurations.push(form);
        entityForm = {
            _hid: new HerpId("Form").toString(),
            type: "form",
            name: "entity_form",
            bundle: entity.bundle,
            label: "Entity",
            entity: entity._hid.toString(),
            layouts: [],
        };
        test.configurations.push(entityForm);

        await LayoutService.getInstance().init();
        await FormService.getInstance().init();
    });

    beforeEach(async () => {
        await test.beforeEach();
        // Clean up collaborations between tests
        for (const collab of FormCollaborationService.getInstance().getCollaborations()) {
            collab.delete();
        }
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });


    it("should be a singleton", () => {
        expect(FormCollaborationResolver.getInstance()).toBe(FormCollaborationResolver.getInstance());
    });


    describe("getCollaboration", () => {

        it("should create a new collaboration with join permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
                ContentGenerator.users.permission("Content__system__users", ["read", "update"]),
                IDENTITY_MANAGER,
            ]));

            const collaborationId = `${form._hid}__Content__system__users.123456`;
            const collaboration = await FormCollaborationResolver.getInstance().getCollaboration({
                collaborationId,
                user,
            });

            expect(collaboration).toBeDefined();
            expect(collaboration.name).toBe(collaborationId);
        });


        it("should throw without join permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FormCollaboration", ["join"], { type: "disallow" }),
            ]));

            const collaborationId = `${form._hid}__Content__system__users.123456`;

            await expect(
                FormCollaborationResolver.getInstance().getCollaboration({
                    collaborationId,
                    user,
                })
            ).rejects.toThrow();
        });


        it("should return existing collaboration on second call", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
                ContentGenerator.users.permission("Content__system__users", ["read", "update"]),
                IDENTITY_MANAGER,
            ]));

            const collaborationId = `${form._hid}__Content__system__users.123456`;

            const collaboration1 = await FormCollaborationResolver.getInstance().getCollaboration({
                collaborationId,
                user,
            });
            const collaboration2 = await FormCollaborationResolver.getInstance().getCollaboration({
                collaborationId,
                user,
            });

            expect(collaboration1).toBe(collaboration2);
        });


        it("should set document-level permissions on new collaboration", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
                ContentGenerator.users.permission("Content__system__users", ["read", "update"]),
                IDENTITY_MANAGER,
            ]));

            const collaborationId = `${form._hid}__Content__system__users.123456`;

            const collaboration = await FormCollaborationResolver.getInstance().getCollaboration({
                collaborationId,
                user,
            });

            expect(collaboration.permissionToChange).toBeDefined();
            expect(collaboration.permissionToRead).toBeDefined();
        });


        it("should set content-level permissions on new collaboration", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
                ContentGenerator.users.permission("Content__system__users", ["read", "update"]),
                IDENTITY_MANAGER,
            ]));

            const collaborationId = `${form._hid}__Content__system__users.123456`;

            const collaboration = await FormCollaborationResolver.getInstance().getCollaboration({
                collaborationId,
                user,
            });

            expect(collaboration.permissionContentChange).toBeDefined();
            expect(collaboration.permissionContentRead).toBeDefined();
        });


        it("should emit create event for new collaboration", async () => {
            const emitSpy = jest.spyOn(EventLogService.getInstance(), "emit");

            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
                ContentGenerator.users.permission("Content__system__users", ["read", "update"]),
                IDENTITY_MANAGER,
            ]));

            const collaborationId = `${form._hid}__Content__system__users.123456`;

            await FormCollaborationResolver.getInstance().getCollaboration({
                collaborationId,
                user,
            });

            expect(emitSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: "create",
                    name: "formCollaboration:create",
                    payload: { data: collaborationId },
                })
            );

            emitSpy.mockRestore();
        });


        it("should not emit create event for existing collaboration", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
                ContentGenerator.users.permission("Content__system__users", ["read", "update"]),
                IDENTITY_MANAGER,
            ]));

            const collaborationId = `${form._hid}__Content__system__users.123456`;

            // First call creates
            await FormCollaborationResolver.getInstance().getCollaboration({
                collaborationId,
                user,
            });

            const emitSpy = jest.spyOn(EventLogService.getInstance(), "emit");

            // Second call reuses
            await FormCollaborationResolver.getInstance().getCollaboration({
                collaborationId,
                user,
            });

            expect(emitSpy).not.toHaveBeenCalledWith(
                expect.objectContaining({
                    action: "create",
                })
            );

            emitSpy.mockRestore();
        });


        it("should emit delete event when collaboration is deleted", async () => {
            const emitSpy = jest.spyOn(EventLogService.getInstance(), "emit");

            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
                ContentGenerator.users.permission("Content__system__users", ["read", "update"]),
                IDENTITY_MANAGER,
            ]));

            const collaborationId = `${form._hid}__Content__system__users.123456`;

            const collaboration = await FormCollaborationResolver.getInstance().getCollaboration({
                collaborationId,
                user,
            });

            collaboration.delete();

            expect(emitSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: "delete",
                    name: "formCollaboration:delete",
                    payload: { data: collaborationId },
                })
            );

            emitSpy.mockRestore();
        });


        it("should parse bundle and entity names from collaboration ID for events", async () => {
            const emitSpy = jest.spyOn(EventLogService.getInstance(), "emit");

            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
                ContentGenerator.users.permission("Content__system__users", ["read", "update"]),
                IDENTITY_MANAGER,
            ]));

            const collaborationId = `${form._hid}__Content__system__users.123456`;

            await FormCollaborationResolver.getInstance().getCollaboration({
                collaborationId,
                user,
            });

            expect(emitSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    source: expect.arrayContaining(["formCollaboration", "system", "users", collaborationId]),
                })
            );

            emitSpy.mockRestore();
        });


        it("should allow user to join after getCollaboration", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
                ContentGenerator.users.permission("Content__system__users", ["read", "update"]),
                IDENTITY_MANAGER,
            ]));

            const collaborationId = `${form._hid}__Content__system__users.123456`;

            const collaboration = await FormCollaborationResolver.getInstance().getCollaboration({
                collaborationId,
                user,
            });

            const userDoc = await collaboration.join(user);
            expect(userDoc).toBeDefined();
            expect(collaboration.users.size).toBe(1);
        });

    });


    describe("getCollaborationsIdsByBundleAndEntityNames", () => {

        it("should return collaboration IDs for matching bundle and entity", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
                ContentGenerator.users.permission("Content__system__users", ["read", "update"]),
                IDENTITY_MANAGER,
            ]));

            const collaborationId = `${form._hid}__Content__system__users.123456`;

            // Create a collaboration first
            await FormCollaborationResolver.getInstance().getCollaboration({
                collaborationId,
                user,
            });

            const ids = await listRoomIds({
                bundleName: "system",
                entityName: "users",
                user,
            });

            expect(ids).toContain(collaborationId);
        });


        it("should return empty array when no collaborations match", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
                ContentGenerator.users.permission("Content__system__users", ["read", "update"]),
                IDENTITY_MANAGER,
            ]));

            const ids = await listRoomIds({
                bundleName: "system",
                entityName: "users",
                user,
            });

            expect(ids).toHaveLength(0);
        });


        it("should throw without read permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FormCollaboration", ["read"], { type: "disallow" }),
            ]));

            await expect(
                listRoomIds({
                    bundleName: "system",
                    entityName: "users",
                    user,
                })
            ).rejects.toThrow();
        });


        it("should return multiple collaboration IDs", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
                ContentGenerator.users.permission("Content__system__users", ["read", "update"]),
                IDENTITY_MANAGER,
            ]));

            const collaborationId1 = `${form._hid}__Content__system__users.111111`;
            const collaborationId2 = `${form._hid}__Content__system__users.222222`;

            await FormCollaborationResolver.getInstance().getCollaboration({
                collaborationId: collaborationId1,
                user,
            });
            await FormCollaborationResolver.getInstance().getCollaboration({
                collaborationId: collaborationId2,
                user,
            });

            const ids = await listRoomIds({
                bundleName: "system",
                entityName: "users",
                user,
            });

            expect(ids).toHaveLength(2);
            expect(ids).toContain(collaborationId1);
            expect(ids).toContain(collaborationId2);
        });


        it("should not return collaborations from other entities", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
                ContentGenerator.users.permission("Content__system__users", ["read", "update"]),
                IDENTITY_MANAGER,
            ]));

            const collaborationId = `${form._hid}__Content__system__users.123456`;

            await FormCollaborationResolver.getInstance().getCollaboration({
                collaborationId,
                user,
            });

            const ids = await listRoomIds({
                bundleName: "system",
                entityName: "roles",
                user,
            });

            expect(ids).not.toContain(collaborationId);
        });

    });

    describe("rooms of identity records", () => {

        const joinOnly = () => ContentGenerator.users.user([
            ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
            ContentGenerator.users.permission("Content__system__users", ["read", "update"]),
        ]);

        const manager = () => ContentGenerator.users.user([
            ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
            ContentGenerator.users.permission("Content__system__users", ["read", "update"]),
            IDENTITY_MANAGER,
        ]);

        afterAll(() => {
            // The shared rooms of the last case would keep their presence timers running.
            for (const collaboration of FormCollaborationService.getInstance().getCollaborations()) {
                collaboration.delete();
            }
        });

        it("gives a viewer who is not privileged for users a room of their own on a user record", async () => {
            const user = test.createUser(joinOnly());
            const collaborationId = `${form._hid}__${toHid(contentTypeOf("system", "users"), hidHex(user._hid.toString()))}`;

            // Not even their own record is shared: the first opener's document and every
            // participant's changes end up in what an administrator editing that user saves.
            const own = await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user });
            expect(own.name).toBe(collaborationId);
            expect(FormCollaborationService.getInstance().getCollaboration(collaborationId)).toBeUndefined();

            // The viewer's own tabs share it; an identity manager opening the same id does not.
            const again = await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user });
            expect(again).toBe(own);
            const shared = await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user: test.createUser(manager()) });
            expect(shared).not.toBe(own);
            expect(FormCollaborationService.getInstance().getCollaboration(collaborationId)).toBe(shared);

            own.delete();
        });

        it("refuses an app acting as the user the seat the user's own socket holds", async () => {
            const user = test.createUser(joinOnly());
            const collaborationId = `${form._hid}__Content__system__users.${user._hid.toString().split(".")[1]}`;
            const acting = user.withActingApp("App.6ae1ccbaa552fc128ece65c7");

            // Alone, the acting view joins like any REST caller.
            const room = await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user: acting });
            expect(room.users.size).toBe(0);

            // Once the user sits in the room, the seat carries their uncapped rights: refused.
            await room.join(user);
            await expect(FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user: acting }))
                .rejects.toBeInstanceOf(PermissionError);
            expect(await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user })).toBe(room);

            room.delete();
        });

        it("keeps what a viewer who is not privileged writes out of the shared room", async () => {
            const admin = test.createUser(manager());
            const viewer = test.createUser(joinOnly());
            const collaborationId = `${form._hid}__Content__system__users.6512bd43d9caa6e02c990b0e`;

            const shared = await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user: admin });
            const own = await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user: viewer });
            await shared.join(admin);
            await own.join(viewer);

            // The viewer edits, opens and pings in their own room only; the administrator's room
            // never has them as a participant whose patches or starting document it would take.
            expect(own.users.has(viewer._hid.toString())).toBe(true);
            expect(shared.users.has(viewer._hid.toString())).toBe(false);
            expect(own.users.has(admin._hid.toString())).toBe(false);

            own.delete();
        });

        it("keeps the create-form room of a user form private for a viewer who is not privileged", async () => {
            const emitSpy = jest.spyOn(EventLogService.getInstance(), "emit");
            const collaborationId = `${form._hid}__1697000000`;

            // The id names no record; the room's entity — users — comes from its form.
            const own = await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user: test.createUser(joinOnly()) });
            expect(own.name).toBe(collaborationId);
            expect(FormCollaborationService.getInstance().getCollaboration(collaborationId)).toBeUndefined();
            // Neither announced on the event bus …
            expect(emitSpy).not.toHaveBeenCalledWith(expect.objectContaining({ name: "formCollaboration:create" }));
            emitSpy.mockRestore();

            // … nor listed to anyone.
            const managerIds = await listRoomIds({ bundleName: "system", entityName: "users", user: test.createUser(manager()) });
            expect(managerIds).not.toContain(collaborationId);

            own.delete();
        });

        it("keeps a viewer who is not privileged out of the shared rooms of ids naming api keys or roles", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
                ContentGenerator.users.permission("Content", ["all"]),
            ]));
            for (const collaborationId of [
                `${form._hid}__Content__system__userApiKeys.6512bd43d9caa6e02c990b0a`,
                `${form._hid}__Content__system__roles.6512bd43d9caa6e02c990b0b`,
            ]) {
                const own = await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user });
                expect(FormCollaborationService.getInstance().getCollaboration(collaborationId)).toBeUndefined();
                own.delete();
            }
        });

        it("lets an identity manager open the shared room of a user record and announces it under users", async () => {
            const emitSpy = jest.spyOn(EventLogService.getInstance(), "emit");
            const collaborationId = `${form._hid}__Content__shop__orders.6512bd43d9caa6e02c990b0c`;
            const collaboration = await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user: test.createUser(manager()) });
            expect(collaboration.name).toBe(collaborationId);
            expect(FormCollaborationService.getInstance().getCollaboration(collaborationId)).toBe(collaboration);

            // Announced under the form's own type, whatever the id names, so /events withholds it
            // from viewers who could not join it.
            expect(emitSpy).toHaveBeenCalledWith(expect.objectContaining({
                name: "formCollaboration:create",
                source: ["formCollaboration", "system", "users", collaborationId],
            }));
            emitSpy.mockRestore();
        });

        it("starts a fresh room of their own once the old one is deleted", async () => {
            const user = test.createUser(joinOnly());
            const collaborationId = `${form._hid}__Content__system__users.6512bd43d9caa6e02c990b0f`;
            const first = await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user });
            first.delete();
            const second = await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user });
            expect(second).not.toBe(first);
            second.delete();
        });

        it("guards the room of another form by the user record its id names and announces it under users", async () => {
            const emitSpy = jest.spyOn(EventLogService.getInstance(), "emit");
            const collaborationId = `${entityForm._hid}__Content__system__users.6512bd43d9caa6e02c990b20`;

            const shared = await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user: test.createUser(manager()) });
            expect(FormCollaborationService.getInstance().getCollaboration(collaborationId)).toBe(shared);
            expect(emitSpy).toHaveBeenCalledWith(expect.objectContaining({
                name: "formCollaboration:create",
                source: ["formCollaboration", "system", "users", collaborationId],
            }));
            emitSpy.mockRestore();

            const own = await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user: test.createUser(joinOnly()) });
            expect(own).not.toBe(shared);
            own.delete();
        });

        it("lists such a room under its form's type only to a viewer who would share it", async () => {
            const identityManager = test.createUser(manager());
            const collaborationId = `${entityForm._hid}__Content__system__users.6512bd43d9caa6e02c990b21`;
            const unguardedId = `${entityForm._hid}__1697000001`;
            await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user: identityManager });
            await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId: unguardedId, user: identityManager });

            const byType = { bundleName: "system", entityName: entity.name };
            const managerIds = await listRoomIds({ ...byType, user: identityManager });
            expect(managerIds).toEqual(expect.arrayContaining([collaborationId, unguardedId]));

            const viewerIds = await listRoomIds({ ...byType, user: test.createUser(joinOnly()) });
            expect(viewerIds).toEqual([unguardedId]);
        });

        it("does not list the room ids of user records to a viewer who is not privileged", async () => {
            const identityManager = test.createUser(manager());
            const collaborationId = `${form._hid}__Content__system__users.6512bd43d9caa6e02c990b0d`;
            await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user: identityManager });

            const managerIds = await listRoomIds({ bundleName: "system", entityName: "users", user: identityManager });
            expect(managerIds).toContain(collaborationId);

            const viewer = test.createUser(joinOnly());
            const viewerIds = await listRoomIds({ bundleName: "system", entityName: "users", user: viewer });
            expect(viewerIds).toEqual([]);
        });
    });

    describe("rooms of records read through own grants", () => {

        const type = () => contentTypeOf("system", entity.name);
        const ownGrants = () => ContentGenerator.users.user([
            ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
            ContentGenerator.users.permission(type(), ["readOwn", "updateOwn"]),
        ]);

        afterEach(() => {
            jest.restoreAllMocks();
        });

        it("shares the room of a record with its owner, and gives anyone who may not read the record a room of their own", async () => {
            const owner = test.createUser(ownGrants());
            const stranger = test.createUser(ownGrants());
            const recordHid = `${type()}.6512bd43d9caa6e02c990b40`;
            const stored = { _hid: recordHid, createdBy: owner._hid.toString() };
            jest.spyOn(ContentService.getInstance(), "getByNameAndId").mockResolvedValue({ values: stored, cloneValues: () => ({ ...stored }) } as unknown as Content);
            const collaborationId = `${entityForm._hid}__${recordHid}`;

            const shared = await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user: owner });
            expect(FormCollaborationService.getInstance().getCollaboration(collaborationId)).toBe(shared);
            // A participant's change is judged with the record's owner, which the form values lack.
            expect(shared.recordOwnership).toEqual(stored);

            const own = await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user: stranger });
            expect(own).not.toBe(shared);
            own.delete();
            shared.delete();
        });

        it("lists and announces the room of a record only to those who may read the record", async () => {
            const owner = test.createUser(ownGrants());
            const stranger = test.createUser(ownGrants());
            const recordHid = `${type()}.6512bd43d9caa6e02c990b41`;
            const stored = { _hid: recordHid, title: "Owned", createdBy: owner._hid.toString() };
            jest.spyOn(ContentService.getInstance(), "getByNameAndId").mockResolvedValue({ values: stored, cloneValues: () => ({ ...stored }) } as unknown as Content);
            const collaborationId = `${entityForm._hid}__${recordHid}`;

            const heard = new Map<string, IEventLog[]>([["owner", []], ["stranger", []]]);
            const unsubscribes = [
                EventLogResolver.getInstance().subscribe(["formCollaboration"], () => owner, (event) => heard.get("owner")?.push(event)),
                EventLogResolver.getInstance().subscribe(["formCollaboration"], () => stranger, (event) => heard.get("stranger")?.push(event)),
            ];
            try {
                const shared = await FormCollaborationResolver.getInstance().getCollaboration({ collaborationId, user: owner });
                const byType = { bundleName: "system", entityName: entity.name };
                expect(await listRoomIds({ ...byType, user: owner })).toContain(collaborationId);
                expect(await listRoomIds({ ...byType, user: stranger })).not.toContain(collaborationId);

                shared.delete();
                await new Promise((resolve) => setTimeout(resolve, 20));
                expect(heard.get("owner")?.map((event) => event.name)).toEqual(["formCollaboration:create", "formCollaboration:delete"]);
                expect(heard.get("stranger")).toEqual([]);
            } finally {
                unsubscribes.forEach((unsubscribe) => unsubscribe());
            }
        });
    });

});


// ====================================================================
// Legacy tests (old API - commented out for reference)
// ====================================================================

// import User from "../system/user/User.js";
// import { FormStateCollaborationActions } from "../system/formsCollaboration/IFormsCollaborations.js";

// jest.useFakeTimers();
// describe("Test FormCollaborationResolver (Legacy)", () => {

//     const test = new TestSetup();

//     let entity;
//     let form;
//     beforeAll(async () => {
//         entity = ConfigurationGenerator.entities.entity();
//         test.addConfiguration(entity);
//         form = ConfigurationGenerator.forms.user();
//         test.addConfiguration(form);

//         await test.beforeAll();
//         await LayoutService.getInstance().init();
//         await FormService.getInstance().init();
//     });

//     beforeEach(async () => {
//         await test.beforeEach();
//     });

//     afterEach(async () => {
//         await test.afterEach();
//     });

//     afterAll(async () => {
//         await test.afterAll();
//     });

//     it('smoke test', () => {
//         expect(FormCollaborationResolver.getInstance()).toBeInstanceOf(FormCollaborationResolver);
//     });

//     describe("join and leaving a from collaboration", () => {

//         it("should join a collaboration with permission", async () => {
//             const user = test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//             ]));
//             const collaboration = await FormCollaborationResolver.getInstance().join("collaborationId", {user, formId: form._hid});
//            expect(collaboration.presence).toHaveLength(1);
//         });


//         it("should not join a collaboration without permission", async () => {
//             const user = test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"], {type: "disallow"}),
//             ]));
//             expect.assertions(1);
//             try {
//                 await FormCollaborationResolver.getInstance().join("collaborationId", {user, formId: form._hid});
//             } catch (e) {
//                 expect(e).toBeInstanceOf(Error);
//             }
//         });


//         it("should leave a collaboration with permission", async () => {
//             const user = test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//             ]));
//             let collaborationId = "collaborationId2";
//             await FormCollaborationResolver.getInstance().join(collaborationId, {user, formId: form._hid});
//             const collaboration = await FormCollaborationResolver.getInstance().leave(collaborationId, {user});
//            expect(collaboration.presence).toHaveLength(0);
//         });


//         it("should not leave a collaboration without permission", async () => {
//             const user = test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"], {type: "disallow"}),
//             ]));
//             expect.assertions(1);
//             try {
//                 await FormCollaborationResolver.getInstance().leave("collaborationId", {user});
//             } catch (e) {
//                 expect(e).toBeInstanceOf(Error);
//             }
//         });
//     });


//     describe("reading FormCollaborations", () => {
//         let user1: User;
//         const collaborationId = "collaboration3";

//         beforeAll(async () => {
//             FormCollaborationService.getInstance().closeAllCollaborations();
//             user1 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//             ]));
//             await FormCollaborationResolver.getInstance().join(collaborationId, {user: user1, formId: form._hid});
//             await FormCollaborationResolver.getInstance().addEvent({
//                 collaborationId,
//                 type: "SET_VALUE",
//                 userId: user1._hid.toString(),
//                 fieldPath: ["email"],
//                 source: "local",
//                 value: "newMail@example.com"
//             }, user1);
//             await FormCollaborationResolver.getInstance().addEvent({
//                 collaborationId,
//                 type: "SET_VALUE",
//                 userId: user1._hid.toString(),
//                 fieldPath: ["language"],
//                 source: "local",
//                 value: "de"
//             }, user1);
//         });

//         it("should read events of a form collaboration with permission", async () => {
//             const user2 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//             ]));
//             const collaboration = await FormCollaborationResolver.getInstance().getFormCollaboration(collaborationId, user2);
//             expect(collaboration.contextEvents).toHaveLength(2);
//         });

//         it("should read events of a form collaboration with partial permission", async () => {
//             const user2 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//                 ContentGenerator.users.permission("Content__system__users", ["read"], {type: "disallow", fields: ["email"]}),
//             ]));
//             const collaboration = await FormCollaborationResolver.getInstance().getFormCollaboration(collaborationId, user2);
//             expect(collaboration.contextEvents).toHaveLength(1);
//         });

//         it("should have empty events of a form collaboration with no content permission", async () => {
//             const user2 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//                 ContentGenerator.users.permission("Content__system__users", ["read"], {type: "disallow"}),
//               ]));
//             const collaboration = await FormCollaborationResolver.getInstance().getFormCollaboration(collaborationId, user2);
//             expect(collaboration.contextEvents).toHaveLength(0);
//         });
//     });


//     describe("adding events to a collaboration", () => {
//         let user1: User;
//         const collaborationId = "collaborationAdd";

//         beforeAll(async () => {
//             user1 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//             ]));
//             await FormCollaborationResolver.getInstance().join(collaborationId, {user: user1, formId: form._hid});
//         });

//         it("should add an event with permission", async () => {
//             const user2 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//             ]));

//             await FormCollaborationResolver.getInstance().addEvent({
//                 collaborationId,
//                 type: "SET_VALUE",
//                 userId: user2._hid.toString(),
//                 fieldPath: ["email"],
//                 source: "local",
//                 value: "newMail@example.com"
//             }, user2);

//             const collaboration = await FormCollaborationResolver.getInstance().getFormCollaboration(collaborationId, user2);
//             expect(collaboration.contextEvents).toHaveLength(1);
//         });

//         it("should not add an event without permission", async () => {
//             const user2 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//                 ContentGenerator.users.permission("Content__system__users", ["all"], {type: "disallow"}),
//             ]));

//             expect.assertions(1);

//             try {
//                 await FormCollaborationResolver.getInstance().addEvent({
//                     collaborationId,
//                     type: "SET_VALUE",
//                     userId: user2._hid.toString(),
//                     fieldPath: ["email"],
//                     source: "local",
//                     value: "newMail@example.com"
//                 }, user2);
//             } catch (e) {
//                 expect(e).toBeInstanceOf(Error);
//             }
//         });
//     });


//     describe("tests setValue to a collaboration with different permissions", () => {
//         let user1: User;
//         const collaborationId = "collaborationSetValue";

//         beforeAll(async () => {
//             user1 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//             ]));
//             await FormCollaborationResolver.getInstance().join(
//                 collaborationId,
//                 {
//                     user: user1,
//                     formId: form._hid,
//                     initialContent: user1.cloneValues(),
//                 }
//                 );
//         });


//         it("should set values of a collaboration", async () => {
//             const changed = await FormCollaborationResolver.getInstance().setValue(
//                 collaborationId,
//                 {
//                     email: "changed@example.com",
//                 },
//                 user1,
//             );
//             expect(changed).toEqual({
//                 ...user1.cloneValues(),
//                 email: "changed@example.com",
//             });
//         });

//         it("should not set values of a collaboration without permission", async () => {
//             const user2 = test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//                 ContentGenerator.users.permission("Content__system__users", ["update"], {type: "disallow", fields: ["language"]}),
//             ]));
//             expect.assertions(1);
//             try {
//                 await FormCollaborationResolver.getInstance().setValue(
//                     collaborationId,
//                     {
//                         email: "changedAgain@example.com",
//                         language: "be",
//                     },
//                     user2,
//                 );
//             } catch (e) {
//                 expect(e).toBeInstanceOf(Error);
//             }
//         });
//     });

//     describe("tests getValues with permissions", () => {
//         let user1: User;
//         const collaborationId = "collaborationGetValue";

//         beforeAll(async () => {
//             user1 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//             ]));
//             await FormCollaborationResolver.getInstance().join(
//                 collaborationId,
//                 {
//                     user: user1,
//                     formId: form._hid,
//                     initialContent: user1.cloneValues(),
//                 }
//                 );
//         });

//         it("should get all values with overall permission rights", async () => {
//             const data = await FormCollaborationResolver.getInstance().getValues(collaborationId,  user1);
//             expect(data).toEqual(user1.cloneValues());
//         });

//         it("should get partial values with partial permission rights", async () => {
//             const user2 = test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//                 ContentGenerator.users.permission("Content__system__users", ["read"], {type: "disallow", fields: ["password", "language"]}),
//             ]));

//             const data = await FormCollaborationResolver.getInstance().getValues(collaborationId,  user2);
//             let expectedResult = user1.cloneValues();
//             delete expectedResult.language;
//             delete expectedResult.password;

//             expect(data).toEqual(expectedResult);
//         });
//     });
// });
