import { jest } from '@jest/globals';
import ContentGenerator from "../../../test/ContentGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import ContentService from "../content/ContentService.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import type { IRole } from "./Role.js";
import type { IUser } from "./User.js";
import UserService from "./UserService.js";

describe("User App Tests", () => {

    const test = new TestSetup();

    const systemFieldsValues = {
        createdBy: "Content__system__users.60225da27a5b7d4bff0bf776",
        updatedBy: "Content__system__users.60225da27a5b7d4bff0bf776",
        createdAt: new Date(),
        updatedAt: new Date(),
    };

    beforeAll(async () => {
        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();

        // @ts-ignore
        const userService = new UserService();
        UserService.getInstance = jest.fn<() => UserService>().mockImplementation(() => { return userService; });
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });


    it("should fetch a user", async () => {
        test.mocks.MongoAdapter.findDocumentById.mockReturnValue(Promise.resolve({
            email: "me@example.com",
            password: "$2a$08$VvBZAsxInbLN48fWVIvBh.Of0CGtqKaGTHcgICj.LAp01xpbN7NkO",
            language: "en",
            roles: [ "Content.5e46457051e6aab371ec6667"] ,
            ...systemFieldsValues,
        }));

        const user = await UserService.getInstance().getUserById( "Content.5e46457051e6aab371ec6667");

        expect(test.mocks.MongoAdapter.findDocumentById).toHaveBeenCalledTimes(1);
        expect(user.email).toEqual("me@example.com");
        expect(user.password).toEqual("$2a$08$VvBZAsxInbLN48fWVIvBh.Of0CGtqKaGTHcgICj.LAp01xpbN7NkO");
    });


    it("should fetch a role", async () => {
        test.mocks.MongoAdapter.findDocumentById.mockReturnValue(Promise.resolve({
            title: "Admin",
            type: "system",
            permissions: [
                ContentGenerator.users.permission("Content", ["all"])
            ],
            ...systemFieldsValues,
        }));

        const role = await UserService.getInstance().getRoleById( "Content.5e46457051e6aab371ec6667");

        expect(test.mocks.MongoAdapter.findDocumentById).toHaveBeenCalledTimes(1);
        expect(role.title).toEqual("Admin");
        expect(role.type).toEqual("system");
    });


    it("should fetch a user by E-Mail", async () => {
        
        test.mocks.MongoAdapter.findDocuments.mockReturnValue(Promise.resolve([{
            email: "me@example.com",
            password: "$2a$08$VvBZAsxInbLN48fWVIvBh.Of0CGtqKaGTHcgICj.LAp01xpbN7NkO",
            language: "en",
            roles: [ "Content.5e46457051e6aab371ec6667"] ,
            ...systemFieldsValues,
        }]));

        const returnedUser = await UserService.getInstance().getUserByEmail("me@example.com");

        expect(test.mocks.MongoAdapter.findDocuments).toHaveBeenCalledTimes(1);
        expect(returnedUser.email).toEqual("me@example.com");
        expect(returnedUser.language).toEqual("en");
    });

    it('should create a new role', async () => {
        test.spy(ContentService.getInstance(), "create");

        const userId = new HerpId('Content__system__users');

        const roleData: IRole = {
            title: 'Admin',
            permissions: [ContentGenerator.users.permission("Bundle", ["all"]), ],
            type: 'user',
        };
        await UserService.getInstance().createRole(roleData, userId.toString());

        expect(test.mocks.ContentService.create).toHaveBeenCalledWith(expect.objectContaining({
            entity: "roles",
            values: expect.objectContaining({
                title: "Admin",
                type: "user",
            }),
        }));
        expect(test.mocks.ContentService.create.mock.calls[0][0].values.permissions).toHaveLength(1);
    });

    it('should create a new user and a user role', async () => {
        test.spy(ContentService.getInstance(), "create");
        test.spy(UserService.getInstance(), "createRole");

        const userData: IUser = ContentGenerator.users.user();
        await UserService.getInstance().createUser(userData, { creatorUserId: userData['_hid'].toString()});

        expect(test.mocks.ContentService.create).toHaveBeenCalledWith(expect.objectContaining({
            entity: 'users',
            values: expect.objectContaining({
                email: userData.email,
                language: 'en',
            })
        }));


        expect(test.mocks.ContentService.create.mock.calls[0][0].entity).toBe("roles");
        expect(test.mocks.ContentService.create.mock.calls[1][0].entity).toBe("users");
        expect(test.mocks.ContentService.create.mock.calls[1][0].values.roles).toHaveLength(2);
        expect(test.mocks.ContentService.create.mock.calls[1][0].values.roles[1].toString()).toEqual(userData.roles[0].toString());
        expect(test.mocks.UserService.createRole).toHaveBeenCalled();
        expect(test.mocks.UserService.createRole.mock.calls[0][0].title).toEqual(userData.username);
    });


    it('should create a new user with no given id', async () => {
        test.spy(ContentService.getInstance(), "create");
        test.spy(UserService.getInstance(), "createRole");

        const userData: IUser = ContentGenerator.users.user();
        const user = await UserService.getInstance().createUser(userData);

        expect(user.values.createdBy.toString()).toBe(userData.createdBy);
        expect(user.values.updatedBy.toString()).toBe(userData.updatedBy);
    });


    it('should create a new user with a given id', async () => {
        test.spy(ContentService.getInstance(), "create");
        test.spy(UserService.getInstance(), "createRole");

        const userData: IUser = ContentGenerator.users.user();
        const creatorId = new HerpId('Content__system__users');
        const user = await UserService.getInstance().createUser(userData, { creatorUserId: creatorId.toString() });
        expect(user.values.createdBy.toString()).toBe(creatorId.toString());
        expect(user.values.updatedBy.toString()).toBe(creatorId.toString());
    });


    describe('deleteServiceUsers', () => {
        const USER_HID = 'Content__system__users.5e46457051e6aab371ec1111';
        const OWN_ROLE = 'Content__system__roles.5e46457051e6aab371ec2222';
        const OTHER_ROLE = 'Content__system__roles.5e46457051e6aab371ec3333';
        const KEY_ONE = 'Content__system__userApiKeys.5e46457051e6aab371ec4444';
        const KEY_TWO = 'Content__system__userApiKeys.5e46457051e6aab371ec5555';

        const serviceUser = (hid: string = USER_HID) => ({
            _hid: hid,
            email: 'shipping@herp.app',
            userType: ['app'],
            roles: [OWN_ROLE, OTHER_ROLE],
            ...systemFieldsValues,
        });

        const mockCollections = (users: Array<Record<string, unknown>>, keys: Array<Record<string, unknown>>) => {
            test.mocks.MongoAdapter.findDocuments.mockImplementation(
                async (collection: string) => collection === 'system__users' ? users : keys,
            );
        };


        // The address derives from an attacker-choosable manifest name; a staff account under it
        // is never the app subsystem's to remove.
        it('never touches a non-app user under the address', async () => {
            mockCollections([{ ...serviceUser(), userType: ['person'] }], []);
            test.mocks.MongoAdapter.deleteDocumentById.mockImplementation(async () => ({}));

            const removed = await UserService.getInstance().deleteServiceUsers('shipping@herp.app');

            expect(removed).toBe(0);
            expect(test.mocks.MongoAdapter.deleteDocumentById).not.toHaveBeenCalled();
        });


        it('removes the user, its own role and every api key it issued — the other roles stay', async () => {
            mockCollections([serviceUser()], [{ _hid: KEY_ONE }, { _hid: KEY_TWO }]);
            test.mocks.MongoAdapter.deleteDocumentById.mockImplementation(async () => ({}));

            const removed = await UserService.getInstance().deleteServiceUsers('shipping@herp.app');

            expect(removed).toBe(1);
            const deleted = test.mocks.MongoAdapter.deleteDocumentById.mock.calls.map((call) => call[1]);
            expect(deleted).toEqual([OWN_ROLE, KEY_ONE, KEY_TWO, USER_HID]);
        });


        it('sweeps stray duplicates from installs older than the reuse logic', async () => {
            const second = serviceUser('Content__system__users.5e46457051e6aab371ec6666');
            mockCollections([serviceUser(), second], []);
            test.mocks.MongoAdapter.deleteDocumentById.mockImplementation(async () => ({}));

            expect(await UserService.getInstance().deleteServiceUsers('shipping@herp.app')).toBe(2);
        });


        // The user is the retry's only anchor: a real failure on a key delete must surface BEFORE
        // the user record goes, or the surviving key stays a working credential no retry revisits.
        it('lets a key-delete failure propagate before the user is deleted', async () => {
            mockCollections([serviceUser()], [{ _hid: KEY_ONE }]);
            test.mocks.MongoAdapter.deleteDocumentById.mockImplementation(async (_collection: string, id: string) => {
                if (id === KEY_ONE) {
                    throw new Error('mongo hiccup');
                }
                return {};
            });

            await expect(UserService.getInstance().deleteServiceUsers('shipping@herp.app')).rejects.toThrow('mongo hiccup');
            expect(test.mocks.MongoAdapter.deleteDocumentById.mock.calls.map((call) => call[1])).not.toContain(USER_HID);
        });


        // "Not there any more" is done, not an error — deleteDocumentById trips over the missing
        // document with a TypeError, and the retry must walk on.
        it('treats an already-gone role or key as done', async () => {
            mockCollections([serviceUser()], [{ _hid: KEY_ONE }]);
            test.mocks.MongoAdapter.deleteDocumentById.mockImplementation(async (_collection: string, id: string) => {
                if (id === OWN_ROLE || id === KEY_ONE) {
                    throw new TypeError("Cannot read properties of null (reading 'toObject')");
                }
                return {};
            });

            expect(await UserService.getInstance().deleteServiceUsers('shipping@herp.app')).toBe(1);
            expect(test.mocks.MongoAdapter.deleteDocumentById.mock.calls.map((call) => call[1])).toContain(USER_HID);
        });
    });
});