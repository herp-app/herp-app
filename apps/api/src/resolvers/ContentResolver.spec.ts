import { jest } from '@jest/globals';
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import TestSetup from "../../test/TestSetup.js";
import PermissionService from "../system/permissions/PermissionService.js";
import ContentResolver from "./ContentResolver.js";
import _ from 'lodash';
import MongoAdapter from "../adapters/MongoAdapter.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import SocketService from "../api/websocket/SocketService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import ContentService from "../system/content/ContentService.js";
import UserService from "../system/user/UserService.js";
import type { IContent } from "../system/content/Content.js";
import type { IValues } from "../system/fields/BaseCollection.js";
import InMemorySearchAdapter from "../adapters/search/InMemorySearchAdapter.js";
import { setSearchEngine } from "../system/search/SearchEngineFactory.js";
import IndexerService from "../system/search/IndexerService.js";
import SearchService from "../system/search/SearchService.js";
import EventLogService from "../system/eventLogs/EventLogService.js";
import type EventLog from "../system/eventLogs/EventLog.js";
import { eventToContentChange } from "../system/versions/eventToContentChange.js";
import type { IContentChangeInput } from "../system/versions/buildVersionValues.js";

/**
 * @file Tests of ContentResolver: permission-checked reading, creating, updating and deleting of
 * content, an update without a version (refused without `Special__content__skipVersion`), a write
 * that starts no workflow (refused without `Special__content__skipWorkflowTriggering`), and the
 * search across types — permission and tenant scoping, per-type mode and the free-text options,
 * whose search-on paths are limited to what the viewer may read.
 */

/**
 * @file Specs of the content resolver: registering the entities' permissions, reading, creating,
 * updating and deleting content with field and record permissions, the audit fields (and their
 * override), search and the content events — and that an administrator acting through an app
 * writes in their own name, never replaying another author. A stored record's `_hid` names its own
 * type, as every write stores it (see FieldHid).
 */

// @ts-ignore
SocketService.getInstance = jest.fn().mockImplementation(() => { 
    return {getNamespace: () => ({emit: () => {}})}; 
});

describe("Test ContentResolver", () => {

    const test = new TestSetup();
    let systemFieldsValues;
    

    beforeEach(async () => {
        await test.beforeEach();
    });
            
    beforeAll(async () => {
        jest.useFakeTimers({now: new Date('2018-11-03T14:10:00Z')});

        const bundle = ConfigurationGenerator.bundles.bundle({name: "foo"});
        test.addConfiguration(bundle);

        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "foo",
            fields: {
                text: ConfigurationGenerator.fields.fieldString(),
                on: ConfigurationGenerator.fields.fieldBoolean(),
                age: ConfigurationGenerator.fields.fieldNumber(),
            }
        });
        
        // Counterpart to the (tenant-opted-out) generated entities above: the search
        // tests need one entity that actually is tenant-scoped.
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "scoped",
            disableTenantScope: false,
            fields: {
                text: ConfigurationGenerator.fields.fieldString(),
            }
        });

        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle:  bundle._hid.toString(),
            name: "bar",
            fields: {
                label: ConfigurationGenerator.fields.fieldString(),
                bills: ConfigurationGenerator.fields.fieldMultiple(
                    ConfigurationGenerator.fields.fieldDocument({
                        item: ConfigurationGenerator.fields.fieldString(),
                        price: ConfigurationGenerator.fields.fieldNumber(),
                    })
                ),
                calculation: {...ConfigurationGenerator.fields.fieldNumber(), optional: true},
            }
        });

        await test.beforeAll();

        const socketServiceGetNamespaceMock = jest.spyOn(SocketService.getInstance(), "getNamespace");
        socketServiceGetNamespaceMock.mockImplementation(() => ({
            sendEvent: jest.fn(),
        } as any));

        const author = test.createUser(ContentGenerator.users.user());
        const authorReference = author._hid;

        systemFieldsValues   = {
            createdBy: authorReference,
            updatedBy: authorReference,
            createdAt: new Date('2018-11-01T14:10:00Z'),
            updatedAt: new Date('2018-11-01T14:10:00Z'),
        };
    });

    afterAll(async () => {
        await test.afterAll();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    /** The `payload.data` of the content events of foo/bar the writes in `run` emit. */
    async function contentEventsOf(run: () => Promise<unknown>): Promise<Array<Record<string, unknown>>> {
        const events: Array<Record<string, unknown>> = [];
        const listener = (event: EventLog) => { events.push((event.values.payload?.data ?? {}) as Record<string, unknown>); };
        EventLogService.getInstance().on(["content", "foo", "bar"], listener);
        try {
            await run();
        } finally {
            EventLogService.getInstance().off(listener);
        }
        return events;
    }

    /** A user with full content rights and, besides, the given grants. */
    function writerWith(...grants: Array<ReturnType<typeof ContentGenerator.users.permission>>) {
        return test.createUser(ContentGenerator.users.user([ContentGenerator.users.permission("Content", ["all"]), ...grants]));
    }

    it("should register all entities", () => {
        ContentResolver.getInstance();
        const permissions = PermissionService.getInstance().getPermissions().filter(perm => perm.schemaName.startsWith("Content__foo"));
        // foo (10) + bar (12) + scoped (9: entity, its `text` field, the system fields incl. tenant)
        // + the bundle level `Content__foo` shared by all three
        expect(permissions).toHaveLength(32);
    });

    
    describe("Read content", () => {

        beforeAll(async () => {
            test.spy(MongoAdapter.getInstance(), "findDocuments");
        });

        beforeEach(() => {
            test.mocks.MongoAdapter.findDocuments.mockReturnValue(Promise.resolve([
                {text: "Hello", on: true, age: 1, ...systemFieldsValues},
                {text: "World", on: false, age: 12, ...systemFieldsValues},
                {text: "again", on: true, age: 4, ...systemFieldsValues},
            ]));
            test.mocks.MongoAdapter.countDocuments.mockReturnValue(Promise.resolve(3));
            test.mocks.MongoAdapter.findDocumentById.mockReturnValue(Promise.resolve({_hid: "Content.5e46457051e6aab371ec6667", text: "hERP", on: true, age: 2, ...systemFieldsValues}));
        });

        it("should return all allowed contents", async () => {
            const user = test.createUser(ContentGenerator.users.user());

            const result = await ContentResolver.getInstance().findContent({user, entity: "foo", bundle: "foo"});
            expect(result.data).toHaveLength(3);
        });


        it("should return all contents but strip forbidden properties", async () => {
            const user = test.createUser(
                ContentGenerator.users.user([
                    ContentGenerator.users.permission("Content", ["all"]), 
                    {...ContentGenerator.users.permission("Content__foo__foo", ["read"]), type: "disallow", fields: ["age"]},
                ])
            );
            const result = await ContentResolver.getInstance().findContent({user, entity: "foo", bundle: "foo"});
            expect(result.data).toHaveLength(3);
            expect(result.data[0]).not.toHaveProperty("age");
        });


        it("should return an error when no read permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]), 
                {...ContentGenerator.users.permission("Content__foo__foo", ["read"]), type: "disallow"},
            ]));

            expect.assertions(1);

            try {
                await ContentResolver.getInstance().findContent({user, entity: "foo", bundle: "foo"});
            } catch (e) {
                expect(e).toBeInstanceOf(Error);
            }
        });


        it("should return content by id", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const result = await ContentResolver.getInstance().getContentById({user, entity: "foo", bundle: "foo", id: "Content.5e46457051e6aab371ec6667"});
            expect(_.omit(result, ["createdBy", "updatedBy", "createdAt", "updatedAt", "deleted", "_can"])).toEqual({_hid: "Content.5e46457051e6aab371ec6667", _label: "hERP", text: "hERP", on: true, age: 2});
            expect(test.mocks.MongoAdapter.findDocumentById).toHaveBeenCalledWith(
                "foo__foo", "Content.5e46457051e6aab371ec6667",
                // fieldsToReturn/populate unused; the SCHEMA rides along so
                // virtual (backwards) fields resolve like list reads.
                undefined, undefined, "main", expect.anything());
        });


        it("should return content by id and strip forbidden fields", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__foo", ["all"]),
                ContentGenerator.users.permission("Content__foo__foo", ["read"], {type: "disallow", fields: ["age"]}),
                ContentGenerator.users.permission("Content__foo__foo", ["all"], {type: "disallow", fields: ["on"]}),
            ]));
            const result = await ContentResolver.getInstance().getContentById({user, entity: "foo", bundle: "foo", id: "Content.5e46457051e6aab371ec6667"});
            expect(_.omit(result, ["createdBy", "updatedBy", "createdAt", "updatedAt", "deleted", "_can"])).toEqual({_hid: "Content.5e46457051e6aab371ec6667", _label: "hERP", text: "hERP"});
            expect(test.mocks.MongoAdapter.findDocumentById).toHaveBeenCalledWith(
                "foo__foo", "Content.5e46457051e6aab371ec6667",
                // fieldsToReturn/populate unused; the SCHEMA rides along so
                // virtual (backwards) fields resolve like list reads.
                undefined, undefined, "main", expect.anything());
        });


        it("should throw an error if no permissions are granted", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__foo__foo", ["read"], {type: "disallow"}),
            ]));
            expect.assertions(1);

            try {
                await ContentResolver.getInstance().getContentById({user, entity: "foo", bundle: "foo", id: "Content.5e46457051e6aab371ec6667"});
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });

        it("returns per-record _can reflecting a filter-based update disallow", async () => {
            const canOf = (r: IValues) => r._can as { update: boolean; delete: boolean };

            // Record has on===true; this role denies update while on==true.
            const denied = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__foo__foo", ["update"], {type: "disallow", filter: JSON.stringify({on: {$eq: true}})}),
            ]));
            const deniedResult = await ContentResolver.getInstance().getContentById({user: denied, entity: "foo", bundle: "foo", id: "Content.5e46457051e6aab371ec6667"});
            expect(canOf(deniedResult).update).toBe(false);

            const allowed = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
            ]));
            const allowedResult = await ContentResolver.getInstance().getContentById({user: allowed, entity: "foo", bundle: "foo", id: "Content.5e46457051e6aab371ec6667"});
            expect(canOf(allowedResult).update).toBe(true);
        });

    });


    describe("create content", () => {
        const createMock = jest.spyOn(ContentService.getInstance(), "create");

        const exampleContent = {
            label: "TV",
            bills: [
                {item:"repair", price: 100},
                {item:"mounting", price: 10},
            ],
            calculation: 110,
        };


        afterEach(() => {
            createMock.mockClear();
        });


        it("should create a content with given permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__foo__foo", ["read"], {type: "disallow"}),
            ]));
            const content = await ContentResolver.getInstance().createContent({user, bundle: "foo", entity: "bar", content: exampleContent});
            expect(createMock).toHaveBeenCalled();
            expect(content.label).toBe("TV");
            expect(content.bills[0].item).toBe("repair");
            expect(content.bills[1].item).toBe("mounting");
            expect(content.calculation).toBe(110);
            expect(content.createdBy.toString()).toBe(user._hid.toString());
            expect(content.createdAt).toEqual(new Date('2018-11-03T14:10:00.000Z'));
            expect(content.updatedBy.toString()).toBe(user._hid.toString());
            expect(content.updatedAt).toEqual(new Date('2018-11-03T14:10:00.000Z'));
        });


        it("an administrator acting through an app creates content in their own name and cannot replay another author", async () => {
            const admin = test.createUser(ContentGenerator.users.user());
            const acting = admin.withActingApp("App.aa0000000000000000000001");
            const originalAuthor = "Content__system__users.60225da27a5b7d4bff0bf776";

            const content = await ContentResolver.getInstance().createContent({user: acting, bundle: "foo", entity: "bar", content: exampleContent});
            expect(createMock).toHaveBeenCalled();
            expect(content.label).toBe("TV");
            expect(content.createdBy.toString()).toBe(admin._hid.toString());

            // The createdFields override is administration: the payload's author is not kept.
            const replayed = await ContentResolver.getInstance().createContent({user: acting, bundle: "foo", entity: "bar", content: {
                ...exampleContent,
                createdBy: originalAuthor,
                updatedBy: originalAuthor,
            }});
            expect(replayed.createdBy.toString()).toBe(admin._hid.toString());
            expect(replayed.updatedBy.toString()).toBe(admin._hid.toString());

            // The administrator themself may replay it.
            const own = await ContentResolver.getInstance().createContent({user: admin, bundle: "foo", entity: "bar", content: {
                ...exampleContent,
                createdBy: originalAuthor,
            }});
            expect(own.createdBy.toString()).toBe(originalAuthor);
        });
 
 
        it("should create a content with partial permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__foo__bar", ["all"], {type: "disallow", fields: ["calculation"]}),
            ]));
            const content = await ContentResolver.getInstance().createContent({user, bundle: "foo", entity: "bar", content: exampleContent});

            expect(createMock).toHaveBeenCalled();
            expect(content.label).toBe("TV");
            expect(content.bills[0].item).toBe("repair");
            expect(content.bills[1].item).toBe("mounting");
            expect(content.calculation).toBeUndefined();
        });

        
        it("should not create a content with partial permission on a required field", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__foo__bar", ["create"], {type: "disallow", fields: ["label"]}),
            ]));

            expect.assertions(1);
            try {
                const content = await ContentResolver.getInstance().createContent({user, bundle: "foo", entity: "bar", content: exampleContent});
            } catch (e) {
                expect(e).toBeInstanceOf(Error);
            }
        });


        it("should keep the payload's createdBy/createdAt when the user may override created fields", async () => {
            // The integrator imports records from foreign systems (e.g. AvERP)
            // and replays the original author + timestamps. With the
            // `content.createdFields` override permission these must survive
            // instead of being stamped with the acting user / now.
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Special", ["create"], {fields: ["content.createdFields"]}),
            ]));
            const originalAuthor = "Content__system__users.60225da27a5b7d4bff0bf776";
            const content = await ContentResolver.getInstance().createContent({user, bundle: "foo", entity: "bar", content: {
                ...exampleContent,
                createdBy: originalAuthor,
                updatedBy: originalAuthor,
                createdAt: new Date('2001-02-03T04:05:06.000Z'),
                updatedAt: new Date('2002-03-04T05:06:07.000Z'),
            }});

            expect(createMock).toHaveBeenCalled();
            expect(content.label).toBe("TV");
            expect(content.createdBy.toString()).toBe(originalAuthor);
            expect(content.createdBy.toString()).not.toBe(user._hid.toString());
            expect(content.updatedBy.toString()).toBe(originalAuthor);
            expect(content.createdAt).toEqual(new Date('2001-02-03T04:05:06.000Z'));
            expect(content.updatedAt).toEqual(new Date('2002-03-04T05:06:07.000Z'));
        });


        it("should honor the flat `Special__content__createdFields` permission shape app manifests declare", async () => {
            // App manifests grant the override as a plain schema string
            // (`schema: Special__content__createdFields`, no fields array) —
            // the shape the integrator's manifest.yml uses. It must unlock the
            // same audit-field replay as the canonical Special+fields shape.
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Special__content__createdFields", ["update", "create", "all"]),
            ]));
            const originalAuthor = "Content__system__users.60225da27a5b7d4bff0bf776";
            const content = await ContentResolver.getInstance().createContent({user, bundle: "foo", entity: "bar", content: {
                ...exampleContent,
                createdBy: originalAuthor,
                updatedBy: originalAuthor,
                createdAt: new Date('2001-02-03T04:05:06.000Z'),
                updatedAt: new Date('2002-03-04T05:06:07.000Z'),
            }});

            expect(createMock).toHaveBeenCalled();
            expect(content.createdBy.toString()).toBe(originalAuthor);
            expect(content.updatedBy.toString()).toBe(originalAuthor);
            expect(content.createdAt).toEqual(new Date('2001-02-03T04:05:06.000Z'));
            expect(content.updatedAt).toEqual(new Date('2002-03-04T05:06:07.000Z'));
        });


        it("keeps the replayed author even when the role may not read users", async () => {
            // An app writing in the asking user's name (the calculator's results) holds the
            // override but no read permission on the users entity. The field-level filter must
            // not strip the author reference for the missing read right, or the override never
            // sees it and the app is stamped instead.
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__foo", ["read", "create", "update"]),
                ContentGenerator.users.permission("Special__content__createdFields", ["create", "update"]),
            ]));
            const originalAuthor = "Content__system__users.60225da27a5b7d4bff0bf776";
            const content = await ContentResolver.getInstance().createContent({user, bundle: "foo", entity: "bar", content: {
                ...exampleContent,
                createdBy: originalAuthor,
                updatedBy: originalAuthor,
            }});

            expect(createMock).toHaveBeenCalled();
            expect(content.createdBy.toString()).toBe(originalAuthor);
            expect(content.updatedBy.toString()).toBe(originalAuthor);
        });


        it("attributes the content event to the named author, so versions and the latest changes show that user", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__foo", ["read", "create", "update"]),
                ContentGenerator.users.permission("Special__content__createdFields", ["create", "update"]),
            ]));
            const originalAuthor = "Content__system__users.60225da27a5b7d4bff0bf776";
            const actors: Array<string | undefined> = [];
            const listener = (event: EventLog) => {
                const data = (event.payload as { data?: { actor?: string } } | undefined)?.data;
                actors.push(data?.actor);
            };
            EventLogService.getInstance().on(["content", "foo", "bar"], listener);
            try {
                await ContentResolver.getInstance().createContent({user, bundle: "foo", entity: "bar", content: { ...exampleContent, createdBy: originalAuthor, updatedBy: originalAuthor }});
                await ContentResolver.getInstance().createContent({user, bundle: "foo", entity: "bar", content: exampleContent});
            } finally {
                EventLogService.getInstance().off(listener);
            }
            expect(actors).toEqual([originalAuthor, user._hid.toString()]);
        });


        it("should create a user but should proxy information to UserService", async () => {
            // Creating users is administration (guardedEntities): the default generated user is
            // an administrator. A `Content: all` role alone is refused, see guarded-entities.e2e.spec.ts.
            const user = test.createUser(ContentGenerator.users.user());
            // Stub the real createUser: this test only asserts that
            // createContent delegates user creation to UserService. Calling
            // through would re-build a structuredClone'd date that fails
            // `instanceof Date` under jest fake timers (cross-realm artifact,
            // not a production bug). Rebuild with fresh dates in the stub.
            test.spy(UserService.getInstance(), "createUser");
            test.mocks.UserService.createUser.mockImplementation(async (data: any) =>
                ContentService.getInstance().getContentSchemaByName("system", "users").build({
                    ...data,
                    createdAt: new Date(),
                    updatedAt: new Date(),
                }),
            );
            const newUser = ContentGenerator.users.user();
            await ContentResolver.getInstance().createContent({user, bundle: "Bundle.60225c7f7b6d3248e45a5f00", entity: "users", content: newUser});
            expect(test.mocks.UserService.createUser).toHaveBeenCalled();
        });

        describe("without workflow triggers", () => {
            it("refuses a requested skipWorkflowTriggering without the special permission and writes nothing", async () => {
                // The skipVersion flag is another flag: it grants no skipWorkflowTriggering.
                const user = writerWith(ContentGenerator.users.permission("Special__content__skipVersion", ["create", "update"]));

                await expect(ContentResolver.getInstance().createContent({
                    user, bundle: "foo", entity: "bar", content: { ...exampleContent }, requestedSkipWorkflowTriggering: true,
                })).rejects.toBeInstanceOf(PermissionError);
                expect(createMock).not.toHaveBeenCalled();
            });

            it("marks the create event for a holder of the flat flag, the record is written", async () => {
                const user = writerWith(ContentGenerator.users.permission("Special__content__skipWorkflowTriggering", ["create"]));
                let content: IValues | undefined;

                const events = await contentEventsOf(async () => {
                    content = await ContentResolver.getInstance().createContent({
                        user, bundle: "foo", entity: "bar", content: { ...exampleContent }, requestedSkipWorkflowTriggering: true,
                    });
                });

                expect(content?.label).toBe("TV");
                expect(events).toHaveLength(1);
                expect(events[0].skipWorkflowTriggering).toBe(true);
            });

            it("leaves a normal create unmarked, also for a holder of the permission", async () => {
                const user = writerWith(ContentGenerator.users.permission("Special__content__skipWorkflowTriggering", ["create"]));

                const events = await contentEventsOf(() => ContentResolver.getInstance().createContent({
                    user, bundle: "foo", entity: "bar", content: { ...exampleContent },
                }));

                expect(events).toHaveLength(1);
                expect(events[0]).not.toHaveProperty("skipWorkflowTriggering");
            });
        });
    });


    describe("update content", () => {
        const updateMock = jest.spyOn(ContentService.getInstance(), "update");
        test.spy(ContentService.getInstance(), "getByNameAndId");

        beforeEach(() => {
            const exampleContent = {
                _hid: "Content__foo__bar.5e46457051e6aab371ec6667",
                label: "TV",
                bills: [
                    {item:"repair", price: 100},
                    {item:"mounting", price: 10},
                ],
                calculation: 110,
                ...systemFieldsValues,
            };

            test.mocks.ContentService.getByNameAndId.mockReturnValue(Promise.resolve(ContentService.getInstance().getContentSchemaByName("foo", "bar").build(exampleContent)));
        });


        it("should update a content with given permission", async () => {
            const updateData: Partial<IContent> = {
                label: "Television",
                calculation: 1000,
            };
            
            const user = test.createUser(ContentGenerator.users.user());
            const content = await ContentResolver.getInstance().updateContent({user, bundle: "foo", entity: "bar", id: "Content.5e46457051e6aab371ec6667", content: updateData});

            expect(updateMock).toHaveBeenCalled();
            expect(content.label).toBe("Television");
            expect(content.bills[0].item).toBe("repair");
            expect(content.bills[1].item).toBe("mounting");
            expect(content.calculation).toBe(1000);
            expect(content.updatedBy.toString()).toBe(user._hid.toString());
            expect(content.updatedAt).toEqual(new Date('2018-11-03T14:10:00.000Z'));
        });


        it("should keep the payload's updatedBy/updatedAt when the user may override created fields", async () => {
            // The integrator replays the original editor + save timestamp from
            // the source system (e.g. AvERP BENUTZER/GESPEICHERT) on updates.
            // With the override permission the payload values must survive
            // instead of being stamped with the acting user / now.
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Special", ["update"], {fields: ["content.createdFields"]}),
            ]));
            const originalEditor = "Content__system__users.60225da27a5b7d4bff0bf776";
            const content = await ContentResolver.getInstance().updateContent({user, bundle: "foo", entity: "bar", id: "Content.5e46457051e6aab371ec6667", content: {
                label: "Television",
                updatedBy: originalEditor,
                updatedAt: new Date('2003-04-05T06:07:08.000Z'),
            }});

            expect(updateMock).toHaveBeenCalled();
            expect(content.label).toBe("Television");
            expect(content.updatedBy.toString()).toBe(originalEditor);
            expect(content.updatedBy.toString()).not.toBe(user._hid.toString());
            expect(content.updatedAt).toEqual(new Date('2003-04-05T06:07:08.000Z'));
        });


        it("should honor the flat `Special__content__createdFields` permission shape on update", async () => {
            // Same override, but granted the way app manifests declare it: a
            // plain schema string without a fields array (integrator
            // manifest.yml). Must behave exactly like the canonical shape.
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Special__content__createdFields", ["update", "create", "all"]),
            ]));
            const originalEditor = "Content__system__users.60225da27a5b7d4bff0bf776";
            const content = await ContentResolver.getInstance().updateContent({user, bundle: "foo", entity: "bar", id: "Content.5e46457051e6aab371ec6667", content: {
                label: "Television",
                updatedBy: originalEditor,
                updatedAt: new Date('2003-04-05T06:07:08.000Z'),
            }});

            expect(updateMock).toHaveBeenCalled();
            expect(content.updatedBy.toString()).toBe(originalEditor);
            expect(content.updatedAt).toEqual(new Date('2003-04-05T06:07:08.000Z'));
        });


        it("should stamp the acting user when the payload merely ECHOES the persisted audit values despite the override permission", async () => {
            // Every form sends the loaded record back, audit fields included.
            // An admin holding the override permission must still see their
            // own edits bump updatedBy/updatedAt — an unchanged echo is no replay.
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Special__content__createdFields", ["update", "create", "all"]),
            ]));
            const content = await ContentResolver.getInstance().updateContent({user, bundle: "foo", entity: "bar", id: "Content.5e46457051e6aab371ec6667", content: {
                label: "Television",
                updatedBy: systemFieldsValues.updatedBy,
                updatedAt: new Date('2018-11-01T14:10:00Z'),
            }});

            expect(updateMock).toHaveBeenCalled();
            expect(content.label).toBe("Television");
            expect(content.updatedBy.toString()).toBe(user._hid.toString());
            expect(content.updatedAt).toEqual(new Date('2018-11-03T14:10:00.000Z'));
        });


        it("should replay only the audit fields that actually changed", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Special__content__createdFields", ["update", "create", "all"]),
            ]));
            const originalEditor = "Content__system__users.60225da27a5b7d4bff0bf776";
            const content = await ContentResolver.getInstance().updateContent({user, bundle: "foo", entity: "bar", id: "Content.5e46457051e6aab371ec6667", content: {
                label: "Television",
                updatedBy: originalEditor, // replayed (differs from the persisted editor)
                updatedAt: new Date('2018-11-01T14:10:00Z'), // echo of the persisted timestamp
            }});

            expect(content.updatedBy.toString()).toBe(originalEditor);
            expect(content.updatedAt).toEqual(new Date('2018-11-03T14:10:00.000Z'));
        });


        it("should stamp the acting user when updatedBy/updatedAt are supplied WITHOUT the override permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
            ]));
            const content = await ContentResolver.getInstance().updateContent({user, bundle: "foo", entity: "bar", id: "Content.5e46457051e6aab371ec6667", content: {
                label: "Television",
                updatedBy: "Content__system__users.60225da27a5b7d4bff0bf776",
                updatedAt: new Date('2003-04-05T06:07:08.000Z'),
            }});

            expect(updateMock).toHaveBeenCalled();
            expect(content.updatedBy.toString()).toBe(user._hid.toString());
            expect(content.updatedAt).toEqual(new Date('2018-11-03T14:10:00.000Z'));
        });

        it("should update a content with partial permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__foo__bar", ["update"], {type: "disallow", fields: ["label"]}),
            ]));

            const updateData: Partial<IContent> = {
                label: "Television",
                calculation: 1000,
            };

            const content = await ContentResolver.getInstance().updateContent({user, bundle: "foo", entity: "bar", id: "Content.5e46457051e6aab371ec6667", content: updateData});

            expect(updateMock).toHaveBeenCalled();
            expect(content.label).toBe("TV");
            expect(content.bills[0].item).toBe("repair");
            expect(content.bills[1].item).toBe("mounting");
            expect(content.calculation).toBe(1000);
        });


        it("should not update a content without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__foo__bar", ["update", "read"], {type: "disallow"}),
            ]));

            const updateData: Partial<IContent> = {
                label: "Television",
            };

            expect.assertions(1);
            try {
                const content = await ContentResolver.getInstance().updateContent({user, bundle: "foo", entity: "bar", id: "Content.5e46457051e6aab371ec6667", content: updateData});
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });

        it("denies update when the CURRENT record matches a filter-disallow, even if the payload omits the filtered field", async () => {
            // Record has calculation === 110 (from beforeEach). A filter-based
            // disallow on update for calculation==110 must deny — regardless of
            // whether the client includes `calculation` in the payload. Omitting
            // it was the bypass: the gate now evaluates the persisted record, not
            // the payload.
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__foo__bar", ["update"], {type: "disallow", filter: JSON.stringify({calculation: {$eq: 110}})}),
            ]));

            const updateData: Partial<IContent> = { label: "Television" };

            expect.assertions(1);
            try {
                await ContentResolver.getInstance().updateContent({user, bundle: "foo", entity: "bar", id: "Content.5e46457051e6aab371ec6667", content: updateData});
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });

        it("allows updating a record INTO the filtered state (gate is on current state, not the payload)", async () => {
            // Current record does NOT match the filter (calculation !== 110), so
            // the update is allowed even though it transitions the record to 110.
            // The payload-based check would have wrongly denied this.
            test.mocks.ContentService.getByNameAndId.mockReturnValue(Promise.resolve(
                ContentService.getInstance().getContentSchemaByName("foo", "bar").build({
                    _hid: "Content__foo__bar.5e46457051e6aab371ec6667", label: "TV",
                    bills: [{item: "repair", price: 100}], calculation: 999, ...systemFieldsValues,
                }),
            ));

            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__foo__bar", ["update"], {type: "disallow", filter: JSON.stringify({calculation: {$eq: 110}})}),
            ]));

            const updateData: Partial<IContent> = { calculation: 110 };

            await ContentResolver.getInstance().updateContent({user, bundle: "foo", entity: "bar", id: "Content.5e46457051e6aab371ec6667", content: updateData});

            expect(updateMock).toHaveBeenCalled();
        });

        describe("without a version", () => {
            const id = "Content.5e46457051e6aab371ec6667";

            /** The changes the Versions module would record for the updates `run` makes (see eventToContentChange). */
            async function versionsRecorded(run: () => Promise<unknown>): Promise<Array<IContentChangeInput | null>> {
                const changes: Array<IContentChangeInput | null> = [];
                const listener = (event: EventLog) => { changes.push(eventToContentChange(event)); };
                EventLogService.getInstance().on(["content", "foo", "bar"], listener);
                try {
                    await run();
                } finally {
                    EventLogService.getInstance().off(listener);
                }
                return changes;
            }

            it("refuses a requested skipVersion without the special permission and writes nothing", async () => {
                const user = test.createUser(ContentGenerator.users.user([
                    ContentGenerator.users.permission("Content", ["all"]),
                    // The createdFields override is another flag: it grants no skipVersion.
                    ContentGenerator.users.permission("Special__content__createdFields", ["create", "update"]),
                ]));
                updateMock.mockClear();

                await expect(ContentResolver.getInstance().updateContent({
                    user, bundle: "foo", entity: "bar", id, content: { label: "Television" }, requestedSkipVersion: true,
                })).rejects.toBeInstanceOf(PermissionError);
                expect(updateMock).not.toHaveBeenCalled();
            });

            it("refuses it when the role editor's grant is set to disallow, next to an allow of the flat flag", async () => {
                // Without the disallow the allow grants the flag (see the flat-flag case below), so the
                // disallow decides here. It stands after the allow: within one role the checker lets
                // the last entry setting access decide.
                const user = test.createUser(ContentGenerator.users.user([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Special__content__skipVersion", ["update"]),
                    ContentGenerator.users.permission("Special", ["update"], {type: "disallow", fields: ["content", "skipVersion"]}),
                ]));
                updateMock.mockClear();

                await expect(ContentResolver.getInstance().updateContent({
                    user, bundle: "foo", entity: "bar", id, content: { label: "Television" }, requestedSkipVersion: true,
                })).rejects.toBeInstanceOf(PermissionError);
                expect(updateMock).not.toHaveBeenCalled();
            });

            it("honours it for an allowed administrator grant", async () => {
                const user = test.createUser(ContentGenerator.users.user([
                    ContentGenerator.users.permission("Special", ["all"], {fields: ["admin"]}),
                ]));

                const changes = await versionsRecorded(() => ContentResolver.getInstance().updateContent({
                    user, bundle: "foo", entity: "bar", id, content: { label: "Television" }, requestedSkipVersion: true,
                }));

                expect(changes).toEqual([null]);
            });

            it("honours a requested skipVersion for a holder of the flat flag: the update lands, no version is recorded", async () => {
                const user = test.createUser(ContentGenerator.users.user([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Special__content__skipVersion", ["update"]),
                ]));
                let content: IValues | undefined;

                const changes = await versionsRecorded(async () => {
                    content = await ContentResolver.getInstance().updateContent({
                        user, bundle: "foo", entity: "bar", id, content: { label: "Television" }, requestedSkipVersion: true,
                    });
                });

                expect(content?.label).toBe("Television");
                expect(changes).toEqual([null]);
            });

            it("honours it for the role editor's shape of the grant too", async () => {
                const user = test.createUser(ContentGenerator.users.user([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Special", ["update"], {fields: ["content", "skipVersion"]}),
                ]));

                const changes = await versionsRecorded(() => ContentResolver.getInstance().updateContent({
                    user, bundle: "foo", entity: "bar", id, content: { label: "Television" }, requestedSkipVersion: true,
                }));

                expect(changes).toEqual([null]);
            });

            it("records a version for a normal update, also by a holder of the permission", async () => {
                const user = test.createUser(ContentGenerator.users.user([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Special__content__skipVersion", ["update"]),
                ]));

                const changes = await versionsRecorded(() => ContentResolver.getInstance().updateContent({
                    user, bundle: "foo", entity: "bar", id, content: { label: "Television" },
                }));

                expect(changes).toHaveLength(1);
                expect(changes[0]).toMatchObject({ action: "update", before: { label: "TV" }, after: { label: "Television" } });
            });

            it("keeps the platform's own skipVersion (a workflow's Update node) free of the permission", async () => {
                const user = test.createUser(ContentGenerator.users.user([
                    ContentGenerator.users.permission("Content", ["all"]),
                ]));

                const changes = await versionsRecorded(() => ContentResolver.getInstance().updateContent({
                    user, bundle: "foo", entity: "bar", id, content: { label: "Television" }, skipVersion: true,
                }));

                expect(changes).toEqual([null]);
            });
        });

        describe("without workflow triggers", () => {
            const id = "Content.5e46457051e6aab371ec6667";

            it("refuses a requested skipWorkflowTriggering without the special permission and writes nothing", async () => {
                const user = writerWith(ContentGenerator.users.permission("Special__content__skipVersion", ["update"]));
                updateMock.mockClear();

                await expect(ContentResolver.getInstance().updateContent({
                    user, bundle: "foo", entity: "bar", id, content: { label: "Television" }, requestedSkipWorkflowTriggering: true,
                })).rejects.toBeInstanceOf(PermissionError);
                expect(updateMock).not.toHaveBeenCalled();
            });

            it("refuses it when the grant covers another action only", async () => {
                const user = writerWith(ContentGenerator.users.permission("Special__content__skipWorkflowTriggering", ["create"]));
                updateMock.mockClear();

                await expect(ContentResolver.getInstance().updateContent({
                    user, bundle: "foo", entity: "bar", id, content: { label: "Television" }, requestedSkipWorkflowTriggering: true,
                })).rejects.toBeInstanceOf(PermissionError);
                expect(updateMock).not.toHaveBeenCalled();
            });

            it("marks the update event for a holder of the flat flag and still records a version", async () => {
                const user = writerWith(ContentGenerator.users.permission("Special__content__skipWorkflowTriggering", ["update"]));
                let content: IValues | undefined;
                const changes: Array<IContentChangeInput | null> = [];
                const listener = (event: EventLog) => { changes.push(eventToContentChange(event)); };
                EventLogService.getInstance().on(["content", "foo", "bar"], listener);

                let events: Array<Record<string, unknown>> = [];
                try {
                    events = await contentEventsOf(async () => {
                        content = await ContentResolver.getInstance().updateContent({
                            user, bundle: "foo", entity: "bar", id, content: { label: "Television" }, requestedSkipWorkflowTriggering: true,
                        });
                    });
                } finally {
                    EventLogService.getInstance().off(listener);
                }

                expect(content?.label).toBe("Television");
                expect(events).toHaveLength(1);
                expect(events[0].skipWorkflowTriggering).toBe(true);
                expect(changes).toHaveLength(1);
                expect(changes[0]).toMatchObject({ action: "update", after: { label: "Television" } });
            });

            it("honours it for the role editor's shape of the grant too", async () => {
                const user = writerWith(ContentGenerator.users.permission("Special", ["update"], {fields: ["content", "skipWorkflowTriggering"]}));

                const events = await contentEventsOf(() => ContentResolver.getInstance().updateContent({
                    user, bundle: "foo", entity: "bar", id, content: { label: "Television" }, requestedSkipWorkflowTriggering: true,
                }));

                expect(events.map((event) => event.skipWorkflowTriggering)).toEqual([true]);
            });

            it("leaves a normal update unmarked, also for a holder of the permission", async () => {
                const user = writerWith(ContentGenerator.users.permission("Special__content__skipWorkflowTriggering", ["update"]));

                const events = await contentEventsOf(() => ContentResolver.getInstance().updateContent({
                    user, bundle: "foo", entity: "bar", id, content: { label: "Television" },
                }));

                expect(events).toHaveLength(1);
                expect(events[0]).not.toHaveProperty("skipWorkflowTriggering");
            });
        });

        describe("keeping the audit fields", () => {
            // Side data an importer writes onto a record (price tiers, texts) is no edit of the
            // record: the last editor and save time the importer replayed before must stay.
            const id = "Content.5e46457051e6aab371ec6667";
            const storedAt = new Date('2018-11-01T14:10:00Z');

            it("keeps the stored editor and time for a holder of the override, with or without an echo in the payload", async () => {
                const user = writerWith(ContentGenerator.users.permission("Special__content__createdFields", ["update", "create", "all"]));

                const echoed = await ContentResolver.getInstance().updateContent({
                    user, bundle: "foo", entity: "bar", id, requestedKeepAuditFields: true,
                    content: { label: "Television", updatedBy: systemFieldsValues.updatedBy, updatedAt: storedAt },
                });
                const bare = await ContentResolver.getInstance().updateContent({
                    user, bundle: "foo", entity: "bar", id, requestedKeepAuditFields: true,
                    content: { label: "Television" },
                });

                for (const content of [echoed, bare]) {
                    expect(content.label).toBe("Television");
                    expect(content.updatedBy.toString()).toBe(systemFieldsValues.updatedBy.toString());
                    expect(content.updatedAt).toEqual(storedAt);
                }
            });

            it("still takes a replayed editor and time over the kept ones", async () => {
                const user = writerWith(ContentGenerator.users.permission("Special__content__createdFields", ["update"]));
                const originalEditor = "Content__system__users.60225da27a5b7d4bff0bf776";

                const content = await ContentResolver.getInstance().updateContent({
                    user, bundle: "foo", entity: "bar", id, requestedKeepAuditFields: true,
                    content: { label: "Television", updatedBy: originalEditor, updatedAt: new Date('2003-04-05T06:07:08.000Z') },
                });

                expect(content.updatedBy.toString()).toBe(originalEditor);
                expect(content.updatedAt).toEqual(new Date('2003-04-05T06:07:08.000Z'));
            });

            it("refuses the request without the override and writes nothing", async () => {
                const user = writerWith(ContentGenerator.users.permission("Special__content__skipWorkflowTriggering", ["update"]));
                updateMock.mockClear();

                await expect(ContentResolver.getInstance().updateContent({
                    user, bundle: "foo", entity: "bar", id, content: { label: "Television" }, requestedKeepAuditFields: true,
                })).rejects.toBeInstanceOf(PermissionError);
                expect(updateMock).not.toHaveBeenCalled();
            });

            it("refuses it when the override covers creates only", async () => {
                const user = writerWith(ContentGenerator.users.permission("Special__content__createdFields", ["create"]));
                updateMock.mockClear();

                await expect(ContentResolver.getInstance().updateContent({
                    user, bundle: "foo", entity: "bar", id, content: { label: "Television" }, requestedKeepAuditFields: true,
                })).rejects.toBeInstanceOf(PermissionError);
                expect(updateMock).not.toHaveBeenCalled();
            });

            it("stamps the acting user as always when the caller does not ask to keep them", async () => {
                const user = writerWith(ContentGenerator.users.permission("Special__content__createdFields", ["update"]));

                const content = await ContentResolver.getInstance().updateContent({
                    user, bundle: "foo", entity: "bar", id, content: { label: "Television" },
                });

                expect(content.updatedBy.toString()).toBe(user._hid.toString());
                expect(content.updatedAt).toEqual(new Date('2018-11-03T14:10:00.000Z'));
            });
        });
    });


    describe("delete content", () => {

        beforeEach(() => {
            const exampleContent = {
                _hid: "Content__foo__bar.5e46457051e6aab371ec6667",
                label: "TV",
                bills: [
                    {item:"repair", price: 100},
                    {item:"mounting", price: 10},
                ],
                calculation: 110,
                ...systemFieldsValues,
            };

            test.mocks.ContentService.getByNameAndId.mockReturnValue(Promise.resolve(ContentService.getInstance().getContentSchemaByName("foo", "bar").build(exampleContent)));

        });


        it("should delete a content with given permission", async () => {
            const user = test.createUser(ContentGenerator.users.user());

            const content = await ContentResolver.getInstance().deleteContent({user, bundle: "foo", entity: "bar", id: "Content.5e46457051e6aab371ec6667}"});

            expect(content.deleted).toBeTruthy();
            expect(content.label).toBe("TV");
            expect(content.bills[0].item).toBe("repair");
            expect(content.bills[1].item).toBe("mounting");
            expect(content.calculation).toBe(110);
        });


        it("should delete a content with partial  read permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__foo__bar", ["read"], {type: "disallow", fields: ["label"]}),
            ]));

            const content = await ContentResolver.getInstance().deleteContent({user, bundle: "foo", entity: "bar", id: "Content.5e46457051e6aab371ec6667}"});

            expect(content.deleted).toBeTruthy();
            expect(content.label).toBeUndefined();
            expect(content.bills[0].item).toBe("repair");
            expect(content.bills[1].item).toBe("mounting");
            expect(content.calculation).toBe(110);
        });


        it("should not update a content without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__foo__bar", ["delete"], {type: "disallow"}),
            ]));

            expect.assertions(1);

            try {
                await ContentResolver.getInstance().deleteContent({user, bundle: "foo", entity: "bar", id: "Content.5e46457051e6aab371ec6667}"});
            } catch (e) {
                expect(e).toBeInstanceOf(Error);
            }
        });

        describe("without workflow triggers", () => {
            const id = "Content.5e46457051e6aab371ec6667";

            it("refuses a requested skipWorkflowTriggering without the special permission and deletes nothing", async () => {
                const user = writerWith(ContentGenerator.users.permission("Special__content__skipWorkflowTriggering", ["update"]));
                const updateMock = jest.spyOn(ContentService.getInstance(), "update");
                updateMock.mockClear();

                await expect(ContentResolver.getInstance().deleteContent({
                    user, bundle: "foo", entity: "bar", id, requestedSkipWorkflowTriggering: true,
                })).rejects.toBeInstanceOf(PermissionError);
                expect(updateMock).not.toHaveBeenCalled();
            });

            it("marks the delete event for a holder of the flat flag", async () => {
                const user = writerWith(ContentGenerator.users.permission("Special__content__skipWorkflowTriggering", ["delete"]));
                let content: IValues | undefined;

                const events = await contentEventsOf(async () => {
                    content = await ContentResolver.getInstance().deleteContent({
                        user, bundle: "foo", entity: "bar", id, requestedSkipWorkflowTriggering: true,
                    });
                });

                expect(content?.deleted).toBe(true);
                expect(events).toHaveLength(1);
                expect(events[0].skipWorkflowTriggering).toBe(true);
            });
        });

    });


    describe("Search content", () => {
        const INDEX = "content__foo__foo";
        const SCOPED_INDEX = "content__foo__scoped";
        const TENANT = "Content__system__tenants.5e46457051e6aab371ec6661";
        const OTHER_TENANT = "Content__system__tenants.5e46457051e6aab371ec6662";

        beforeEach(async () => {
            const engine = new InMemorySearchAdapter();
            setSearchEngine(engine);
            await engine.defineIndex(INDEX, {
                searchableAttributes: ["text"],
                filterableAttributes: ["_hid", "_type", "on", "age"],
                sortableAttributes: ["age"],
            });
            await engine.upsert(INDEX, [
                { _hid: "Content__foo__foo.1", _type: "foo__foo", text: "Hello", on: true, age: 1 },
                { _hid: "Content__foo__foo.2", _type: "foo__foo", text: "World", on: false, age: 12 },
                { _hid: "Content__foo__foo.3", _type: "foo__foo", text: "again", on: true, age: 4 },
            ]);

            // Tenant-scoped counterpart: only these documents carry a `tenant`.
            await engine.defineIndex(SCOPED_INDEX, {
                searchableAttributes: ["text"],
                filterableAttributes: ["_hid", "_type", "tenant"],
            });
            await engine.upsert(SCOPED_INDEX, [
                { _hid: "Content__foo__scoped.1", _type: "foo__scoped", text: "Hello", tenant: TENANT },
                { _hid: "Content__foo__scoped.2", _type: "foo__scoped", text: "World", tenant: OTHER_TENANT },
            ]);
        });

        afterEach(() => setSearchEngine(undefined));

        it("returns all hits for a permitted user", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
            ]));
            const result = await ContentResolver.getInstance().search({ user, types: ["foo/foo"] });
            expect(result.total).toBe(3);
            expect(result.hits.map(h => h._hid).sort()).toEqual([
                "Content__foo__foo.1", "Content__foo__foo.2", "Content__foo__foo.3",
            ]);
            expect(result.hits[0]._type).toBe("foo__foo");
        });

        it("applies the free-text query", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
            ]));
            const result = await ContentResolver.getInstance().search({ user, types: ["foo/foo"], q: "World" });
            expect(result.hits.map(h => h._hid)).toEqual(["Content__foo__foo.2"]);
        });

        it("applies the caller filter", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
            ]));
            const result = await ContentResolver.getInstance().search({
                user,
                types: ["foo/foo"],
                filter: { fields: { on: { $eq: true } } } as any,
            });
            expect(result.total).toBe(2);
            expect(result.hits.map(h => h._hid).sort()).toEqual(["Content__foo__foo.1", "Content__foo__foo.3"]);
        });

        it("skips a type the user may not read (no leak)", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__foo__foo", ["read"], { type: "disallow" }),
            ]));
            const result = await ContentResolver.getInstance().search({ user, types: ["foo/foo"] });
            expect(result.total).toBe(0);
            expect(result.hits).toHaveLength(0);
        });

        it("does not scope by tenant when the entity opts out (disableTenantScope)", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
            ]));
            // Such an entity carries no `tenant` in its index documents, so filtering
            // on it would drop every hit — the request tenant must be ignored here.
            const result = await ContentResolver.getInstance().search({ user, tenant: TENANT, types: ["foo/foo"] });
            expect(result.total).toBe(3);
        });

        it("scopes by tenant for a tenant-scoped entity", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
            ]));
            const result = await ContentResolver.getInstance().search({ user, tenant: TENANT, types: ["foo/scoped"] });
            expect(result.hits.map(h => h._hid)).toEqual(["Content__foo__scoped.1"]);
        });

        it("passes perType through and reports a total per type", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
            ]));
            jest.spyOn(IndexerService.getInstance(), "ensureIndexFor").mockResolvedValue(true);
            const result = await ContentResolver.getInstance().search({ user, types: ["foo/foo", "foo/scoped"], q: "Hello", perType: 5 });
            expect(result.totals).toEqual({ foo__foo: 1, foo__scoped: 1 });
            expect(result.hits.map(h => h._hid).sort()).toEqual(["Content__foo__foo.1", "Content__foo__scoped.1"]);
        });

        it("enforces the permission read-filter (disallow by field value)", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
                {
                    ...ContentGenerator.users.permission("Content__foo__foo", ["read"]),
                    type: "disallow",
                    filter: JSON.stringify({ text: { $eq: "World" } }),
                },
            ]));
            const result = await ContentResolver.getInstance().search({ user, types: ["foo/foo"] });
            // The disallow filter (text === "World") is reversed into the read-filter,
            // so the "World" document is excluded.
            expect(result.hits.map(h => h._hid).sort()).toEqual(["Content__foo__foo.1", "Content__foo__foo.3"]);
        });

        it("matches the free text only in the searchOn paths the viewer may read", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__foo", ["all"]),
            ]));
            const search = jest.spyOn(SearchService.getInstance(), "search");
            // The roles of a nested user are kept from a viewer who does not manage identities.
            const result = await ContentResolver.getInstance().search({ user, types: ["foo/foo"], q: "World", searchOn: ["text", "createdBy.roles"] });
            expect(search.mock.calls[0][1].searchOn).toEqual(["text"]);
            expect(result.hits.map(h => h._hid)).toEqual(["Content__foo__foo.2"]);
            search.mockRestore();
        });

        it("answers empty without searching when every searchOn path is left out", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__foo", ["all"]),
            ]));
            const search = jest.spyOn(SearchService.getInstance(), "search");
            const result = await ContentResolver.getInstance().search({ user, types: ["foo/foo"], q: "World", searchOn: ["createdBy.roles"], page: 2 });
            expect(result).toEqual({ hits: [], total: 0, page: 2 });
            expect(search).not.toHaveBeenCalled();
            search.mockRestore();
        });

        it("forwards matchAllWords, minScore and withScore", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content", ["all"]),
            ]));
            const resolver = ContentResolver.getInstance();
            const scored = await resolver.search({ user, types: ["foo/foo"], q: "world nothing", withScore: true });
            expect(scored.hits).toEqual([{ _hid: "Content__foo__foo.2", _type: "foo__foo", _score: 0.5 }]);
            expect((await resolver.search({ user, types: ["foo/foo"], q: "world nothing", matchAllWords: true })).total).toBe(0);
            expect((await resolver.search({ user, types: ["foo/foo"], q: "world nothing", minScore: 0.6 })).total).toBe(0);
        });
    });

});