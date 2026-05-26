import { jest } from '@jest/globals';
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import FormService from "../system/forms/FormService.js";
import LayoutService from "../system/layout/LayoutService.js";
import FormCollaborationResolver from "./FormCollaborationResolver.js";
import FormCollaborationService from "../system/formsCollaboration/FormCollaborationService.js";
import EventLogService from "../system/eventLogs/EventLogService.js";


describe("FormCollaborationResolver", () => {

    const test = new TestSetup();

    let form;

    beforeAll(async () => {
        const entity = ConfigurationGenerator.entities.entity();
        test.addConfiguration(entity);

        await test.beforeAll();

        form = ConfigurationGenerator.forms.user();
        test.configurations.push(form);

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
            ]));

            const collaborationId = `${form._hid}__Content__system__users.123456`;

            // Create a collaboration first
            await FormCollaborationResolver.getInstance().getCollaboration({
                collaborationId,
                user,
            });

            const ids = await FormCollaborationResolver.getInstance().getCollaborationsIdsByBundleAndEntityNames({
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
            ]));

            const ids = await FormCollaborationResolver.getInstance().getCollaborationsIdsByBundleAndEntityNames({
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
                FormCollaborationResolver.getInstance().getCollaborationsIdsByBundleAndEntityNames({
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

            const ids = await FormCollaborationResolver.getInstance().getCollaborationsIdsByBundleAndEntityNames({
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
            ]));

            const collaborationId = `${form._hid}__Content__system__users.123456`;

            await FormCollaborationResolver.getInstance().getCollaboration({
                collaborationId,
                user,
            });

            const ids = await FormCollaborationResolver.getInstance().getCollaborationsIdsByBundleAndEntityNames({
                bundleName: "system",
                entityName: "roles",
                user,
            });

            expect(ids).not.toContain(collaborationId);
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
//                     initialContent: user1.getValuesSave(),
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
//                 ...user1.getValuesSave(),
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
//                     initialContent: user1.getValuesSave(),
//                 }
//                 );
//         });

//         it("should get all values with overall permission rights", async () => {
//             const data = await FormCollaborationResolver.getInstance().getValues(collaborationId,  user1);
//             expect(data).toEqual(user1.getValuesSave());
//         });

//         it("should get partial values with partial permission rights", async () => {
//             const user2 = test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//                 ContentGenerator.users.permission("Content__system__users", ["read"], {type: "disallow", fields: ["password", "language"]}),
//             ]));

//             const data = await FormCollaborationResolver.getInstance().getValues(collaborationId,  user2);
//             let expectedResult = user1.getValuesSave();
//             delete expectedResult.language;
//             delete expectedResult.password;

//             expect(data).toEqual(expectedResult);
//         });
//     });
// });
