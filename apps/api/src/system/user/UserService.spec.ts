import { jest } from '@jest/globals';
import Bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import nconf from "nconf";
import { DEFAULT_USER_ROLE_HID } from "herp-types";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import * as Configs from "../../serverconfig/index.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import ContentService from "../content/ContentService.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import NotFoundError from "../systemLogMessages/NotFoundError.js";
import Resolver from "../resolver/Resolver.js";
import type Content from "../content/Content.js";
import type { IRole } from "./Role.js";
import type { IUser } from "./User.js";
import UserService from "./UserService.js";
import userDevicesLoggedInSystemConfiguration from "./UserDevicesLoggedInSystemConfigurations.js";

/**
 * @file Unit tests of UserService: user and role handling (an app role's new permissions reach the
 * Resolver cache the roles are read through; the default user role is created under its fixed hid,
 * found by it or by type and title, and gets permissions added without losing one), revoking an app user's access, the api key an app
 * holds (which the core signs its calls to the app with), the pairing-token
 * lifecycle, refresh-token verification (revocation, deleted users, transient errors) and paired
 * phone sessions with their configurable `sessionDays`.
 */

describe("User App Tests", () => {

    const test = new TestSetup();

    const systemFieldsValues = {
        createdBy: "Content__system__users.60225da27a5b7d4bff0bf776",
        updatedBy: "Content__system__users.60225da27a5b7d4bff0bf776",
        createdAt: new Date(),
        updatedAt: new Date(),
    };

    beforeAll(async () => {
        // The test setup leaves out the device sessions; bootstrap registers them like this.
        userDevicesLoggedInSystemConfiguration();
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
            roles: [ "Content__system__roles.5e46457051e6aab371ec6667"],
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
            roles: [ "Content__system__roles.5e46457051e6aab371ec6667"],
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


    describe('revokeAppUserAccess', () => {
        const USER_HID = 'Content__system__users.5e46457051e6aab371ec1111';
        const OWN_ROLE = 'Content__system__roles.5e46457051e6aab371ec2222';
        const OTHER_ROLE = 'Content__system__roles.5e46457051e6aab371ec3333';
        const KEY_ONE = 'Content__system__userApiKeys.5e46457051e6aab371ec4444';
        const KEY_TWO = 'Content__system__userApiKeys.5e46457051e6aab371ec5555';
        const OLD_PASSWORD = '$2a$08$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ012345678';

        const appUser = (hid: string = USER_HID) => ({
            _hid: hid,
            email: 'shipping@herp.app',
            username: 'shipping',
            realName: 'shipping',
            language: 'en',
            password: OLD_PASSWORD,
            userType: ['app'],
            roles: [OWN_ROLE, OTHER_ROLE],
            ...systemFieldsValues,
        });

        const mockCollections = (users: Array<Record<string, unknown>>, keys: Array<Record<string, unknown>>) => {
            test.mocks.MongoAdapter.findDocuments.mockImplementation(
                async (collection: string) => collection === 'system__users' ? users : keys,
            );
        };

        const deletedIds = () => test.mocks.MongoAdapter.deleteDocumentById.mock.calls.map((call) => call[1]);


        // The address derives from an attacker-choosable manifest name; a staff account under it
        // is never the app subsystem's to lock out.
        it('never touches a non-app user under the address', async () => {
            mockCollections([{ ...appUser(), userType: ['person'] }], []);
            test.mocks.MongoAdapter.deleteDocumentById.mockImplementation(async () => ({}));

            const revoked = await UserService.getInstance().revokeAppUserAccess('shipping@herp.app');

            expect(revoked).toBe(0);
            expect(test.mocks.MongoAdapter.deleteDocumentById).not.toHaveBeenCalled();
            expect(test.mocks.MongoAdapter.updateDocumentById).not.toHaveBeenCalled();
        });


        it('deletes every api key the user issued and scrambles its password — user and roles stay', async () => {
            mockCollections([appUser()], [{ _hid: KEY_ONE }, { _hid: KEY_TWO }]);
            test.mocks.MongoAdapter.deleteDocumentById.mockImplementation(async () => ({}));

            const revoked = await UserService.getInstance().revokeAppUserAccess('shipping@herp.app');

            expect(revoked).toBe(1);
            expect(deletedIds()).toEqual([KEY_ONE, KEY_TWO]);

            const [collection, id, user] = test.mocks.MongoAdapter.updateDocumentById.mock.calls[0];
            expect(collection).toBe('system__users');
            expect(id).toBe(USER_HID);
            expect(user.values.roles.map(String)).toEqual([OWN_ROLE, OTHER_ROLE]);
            expect(user.values.userType).toEqual(['app']);
            // Stored hashed, and not the hash the app was once handed the plain text of.
            expect(String(user.values.password)).toMatch(/^\$2[aby]\$/);
            expect(user.values.password).not.toBe(OLD_PASSWORD);
        });


        // Resolver.resolve answers from its cache until a hid is invalidated, and these writes go
        // straight to the database, past every event that would invalidate them.
        it('drops the user and its api keys from the Resolver cache', async () => {
            mockCollections([appUser()], [{ _hid: KEY_ONE }]);
            test.mocks.MongoAdapter.deleteDocumentById.mockImplementation(async () => ({}));
            const invalidate = jest.spyOn(Resolver, 'invalidate');

            await UserService.getInstance().revokeAppUserAccess('shipping@herp.app');

            expect(invalidate).toHaveBeenCalledWith(KEY_ONE);
            expect(invalidate).toHaveBeenCalledWith(USER_HID);
            invalidate.mockRestore();
        });


        it('revokes stray duplicates from installs older than the reuse logic as well', async () => {
            const second = appUser('Content__system__users.5e46457051e6aab371ec6666');
            mockCollections([appUser(), second], []);

            expect(await UserService.getInstance().revokeAppUserAccess('shipping@herp.app')).toBe(2);
            expect(test.mocks.MongoAdapter.updateDocumentById).toHaveBeenCalledTimes(2);
        });


        // A key whose deletion silently failed would stay a working credential — the failure has
        // to surface, and the uninstall step that called this is retried as a whole.
        it('lets a key-delete failure propagate', async () => {
            mockCollections([appUser()], [{ _hid: KEY_ONE }]);
            test.mocks.MongoAdapter.deleteDocumentById.mockImplementation(async () => {
                throw new Error('mongo hiccup');
            });

            await expect(UserService.getInstance().revokeAppUserAccess('shipping@herp.app')).rejects.toThrow('mongo hiccup');
            expect(test.mocks.MongoAdapter.updateDocumentById).not.toHaveBeenCalled();
        });


        // "Not there any more" is done, not an error — deleteDocumentById answers the missing
        // document with NotFoundError, and the retry must walk on.
        it('treats an already-gone key as done', async () => {
            mockCollections([appUser()], [{ _hid: KEY_ONE }]);
            test.mocks.MongoAdapter.deleteDocumentById.mockImplementation(async () => {
                throw new NotFoundError({ message: `No content found for this request: system__userApiKeys and id: ${KEY_ONE}` });
            });

            expect(await UserService.getInstance().revokeAppUserAccess('shipping@herp.app')).toBe(1);
            expect(test.mocks.MongoAdapter.updateDocumentById).toHaveBeenCalledTimes(1);
        });
    });


    // The core signs its calls to an app with the key the app holds: the newest live key of the
    // app's own user. The key id is the hex the install handed over.
    describe('getAppApiKey', () => {
        const USER_HID = 'Content__system__users.5e46457051e6aab371ec1111';
        const OLD_KEY = 'Content__system__userApiKeys.5e46457051e6aab371ec4444';
        const NEW_KEY = 'Content__system__userApiKeys.5e46457051e6aab371ec5555';
        const GONE_KEY = 'Content__system__userApiKeys.5e46457051e6aab371ec7777';

        const appUser = (userType: Array<string> = ['app']) => ({
            _hid: USER_HID,
            email: 'shipping@herp.app',
            username: 'shipping',
            realName: 'shipping',
            language: 'en',
            userType,
            roles: [],
            ...systemFieldsValues,
        });

        const mockCollections = (users: Array<Record<string, unknown>>, keys: Array<Record<string, unknown>>) => {
            test.mocks.MongoAdapter.findDocuments.mockImplementation(
                async (collection: string) => collection === 'system__users' ? users : keys,
            );
        };

        it('answers the newest live key of the app user, with its hex id and its secret', async () => {
            mockCollections([appUser()], [
                { _hid: OLD_KEY, secret: 'old', createdBy: USER_HID, createdAt: new Date('2026-01-01') },
                { _hid: GONE_KEY, secret: 'gone', createdBy: USER_HID, createdAt: new Date('2026-12-01'), deleted: true },
                { _hid: NEW_KEY, secret: 'new', createdBy: USER_HID, createdAt: new Date('2026-06-01') },
            ]);

            expect(await UserService.getInstance().getAppApiKey('shipping@herp.app'))
                .toEqual({ keyId: '5e46457051e6aab371ec5555', secret: 'new' });
        });

        it('answers nothing for a user that is not an app, or an app user without a key', async () => {
            mockCollections([appUser(['person'])], [{ _hid: NEW_KEY, secret: 'new', createdBy: USER_HID }]);
            expect(await UserService.getInstance().getAppApiKey('shipping@herp.app')).toBeUndefined();

            mockCollections([appUser()], []);
            expect(await UserService.getInstance().getAppApiKey('shipping@herp.app')).toBeUndefined();
        });

        it('answers nothing when two app users hold the address', async () => {
            mockCollections([appUser(), { ...appUser(), _hid: 'Content__system__users.5e46457051e6aab371ec6666' }], [{ _hid: NEW_KEY, secret: 'new', createdBy: USER_HID }]);
            expect(await UserService.getInstance().getAppApiKey('shipping@herp.app')).toBeUndefined();
        });

        // A person may share the address with the app. Only the app user counts.
        it('answers the key of the one app user when a person holds the address as well', async () => {
            const person = { ...appUser(['person']), _hid: 'Content__system__users.5e46457051e6aab371ec6666' };
            mockCollections([person, appUser()], [{ _hid: NEW_KEY, secret: 'new', createdBy: USER_HID, createdAt: new Date('2026-06-01') }]);
            expect(await UserService.getInstance().getAppApiKey('shipping@herp.app'))
                .toEqual({ keyId: '5e46457051e6aab371ec5555', secret: 'new' });
        });
    });


    describe('setAppRolePermissions', () => {
        const MENU = { label: "Menu", schema: "Menu", actions: ["read"], type: "allow" as const };
        const READ = ContentGenerator.users.permission("Content__his__order", ["read"]);
        const UPDATE = ContentGenerator.users.permission("Content__his__order", ["read", "update"]);

        // A user reads its roles through the Resolver (User._loadRoles), whose cache never expires:
        // a permission change written past it reached nobody until a restart.
        it("reaches the app user's next request instead of the role the Resolver cached", async () => {
            const roleHid = new HerpId('Content__system__roles').toString();
            const roleSchema = ContentService.getInstance().getContentSchemaByName('system', 'roles');
            const userValues: IUser = { ...ContentGenerator.users.user(), email: 'shipping@herp.app', roles: [roleHid] };

            // The database: the role as stored, rewritten by the update.
            let stored: IRole = { ...ContentGenerator.users.role([MENU, READ]), _hid: roleHid };
            jest.spyOn(UserService.getInstance(), 'getUserByEmail').mockImplementation(async () => test.createUser(userValues));
            const getByNameAndId = jest.spyOn(ContentService.getInstance(), 'getByNameAndId')
                .mockImplementation(async () => roleSchema.build(stored));
            const update = jest.spyOn(ContentService.getInstance(), 'update').mockImplementation(async (_id: string, content: Content) => {
                stored = content.values as IRole;
                return content;
            });
            // An earlier request of the app loaded its role into the Resolver cache.
            await Resolver.primeCache(roleHid, roleSchema.build(stored));

            expect(await UserService.getInstance().setAppRolePermissions('shipping@herp.app', [UPDATE])).toBe(true);

            const roles = await test.createUser(userValues).getRoles();
            expect(roles[0].permissions.map((permission) => permission.actions)).toEqual([["read"], ["read", "update"]]);

            getByNameAndId.mockRestore();
            update.mockRestore();
        });
    });


    describe('the default user role', () => {
        const READ = ContentGenerator.users.permission("Content__masterdata", ["read"]);
        const ALL = ContentGenerator.users.permission("Content__ordermanagement", ["all"]);
        const roleSchema = () => ContentService.getInstance().getContentSchemaByName('system', 'roles');

        it('is created under the hid it is given, the one every instance shares', async () => {
            test.spy(ContentService.getInstance(), "create");

            await UserService.getInstance().createRole(
                { _hid: DEFAULT_USER_ROLE_HID, title: 'User', type: 'system', permissions: [READ] } as IRole,
                new HerpId('Content__system__users').toString(),
            );

            expect(test.mocks.ContentService.create).toHaveBeenCalledWith(expect.objectContaining({
                values: expect.objectContaining({ _hid: DEFAULT_USER_ROLE_HID, title: 'User' }),
            }));
        });

        it('is found by its hid, and by its type and title on an installation older than the hid', async () => {
            const byHid: IRole = { ...ContentGenerator.users.role([READ]), _hid: DEFAULT_USER_ROLE_HID, title: 'User', type: 'system' };
            const findById = test.mocks.MongoAdapter.findDocumentById;
            findById.mockResolvedValue(byHid);
            expect((await UserService.getInstance().getDefaultUserRole())?.values._hid).toBe(DEFAULT_USER_ROLE_HID);

            const oldHid = new HerpId('Content__system__roles').toString();
            findById.mockResolvedValue(null);
            const find = test.mocks.MongoAdapter.findDocuments;
            find.mockResolvedValue([{ ...byHid, _hid: oldHid }]);
            expect((await UserService.getInstance().getDefaultUserRole())?.values._hid).toBe(oldHid);

            find.mockResolvedValue([]);
            expect(await UserService.getInstance().getDefaultUserRole()).toBeUndefined();

        });

        it('gets the permissions it does not have yet added, and keeps every one it has', async () => {
            let stored: IRole = { ...ContentGenerator.users.role([READ]), _hid: DEFAULT_USER_ROLE_HID, title: 'User', type: 'system' };
            test.mocks.MongoAdapter.findDocumentById.mockImplementation(async () => stored);
            const update = jest.spyOn(ContentService.getInstance(), 'update').mockImplementation(async (_id: string, content: Content) => {
                stored = content.values as IRole;
                return content;
            });
            await Resolver.primeCache(DEFAULT_USER_ROLE_HID, roleSchema().build(stored));

            expect(await UserService.getInstance().grantDefaultUserRolePermissions([READ, ALL])).toBe('granted');
            expect(stored.permissions.map((permission) => [permission.schema, permission.actions])).toEqual([
                ["Content__masterdata", ["read"]], ["Content__ordermanagement", ["all"]],
            ]);
            // What it has is not granted a second time.
            expect(await UserService.getInstance().grantDefaultUserRolePermissions([READ, ALL])).toBe('unchanged');
            expect(update).toHaveBeenCalledTimes(1);

            update.mockRestore();
        });

        it('says so when the installation has no default user role', async () => {
            test.mocks.MongoAdapter.findDocumentById.mockResolvedValue(null);
            test.mocks.MongoAdapter.findDocuments.mockResolvedValue([]);

            expect(await UserService.getInstance().grantDefaultUserRolePermissions([READ])).toBe('noRole');

        });
    });

    describe('pairing tokens', () => {
        const USER = 'Content__system__users.5e46457051e6aab371ec7777';
        const OTHER_USER = 'Content__system__users.5e46457051e6aab371ec8888';
        const TENANT = 'Content__system__tenants.5e46457051e6aab371ec9999';

        it('mints an opaque 256-bit token that lives 120 seconds', () => {
            const minted = UserService.getInstance().createPairingToken(USER, TENANT);

            expect(minted.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
            expect(minted.expiresIn).toBe(120);
            expect(UserService.getInstance().getPairingStatus(USER)).toEqual({ status: 'pending' });
        });

        it('consumes a token once, and the status then reads consumed', () => {
            const { token } = UserService.getInstance().createPairingToken(USER, TENANT);

            expect(UserService.getInstance().consumePairingToken(token, 'Pixel')).toEqual({ userId: USER, tenant: TENANT });
            expect(UserService.getInstance().consumePairingToken(token, 'Other phone')).toEqual({ reason: 'used' });
            expect(UserService.getInstance().getPairingStatus(USER)).toEqual({ status: 'consumed', deviceName: 'Pixel' });
        });

        it('refuses an unknown token', () => {
            UserService.getInstance().createPairingToken(USER);

            expect(UserService.getInstance().consumePairingToken(crypto.randomBytes(32).toString('base64url'), 'Pixel')).toEqual({ reason: 'invalid' });
        });

        it('refuses an expired token, and its status is gone', () => {
            jest.useFakeTimers({ now: new Date('2026-10-15T10:00:00Z') });
            try {
                const { token } = UserService.getInstance().createPairingToken(USER);
                jest.setSystemTime(new Date('2026-10-15T10:02:01Z'));

                expect(UserService.getInstance().consumePairingToken(token, 'Pixel')).toEqual({ reason: 'invalid' });
                expect(UserService.getInstance().getPairingStatus(USER)).toEqual({ status: 'none' });
            } finally {
                jest.useRealTimers();
            }
        });

        it('keeps the consumed status readable past the code\'s end, and the token stays used', () => {
            jest.useFakeTimers({ now: new Date('2026-10-15T10:00:00Z') });
            try {
                const { token } = UserService.getInstance().createPairingToken(USER);
                jest.setSystemTime(new Date('2026-10-15T10:01:59Z'));
                expect(UserService.getInstance().consumePairingToken(token, 'Pixel')).toEqual({ userId: USER, tenant: undefined });

                jest.setSystemTime(new Date('2026-10-15T10:02:30Z'));
                expect(UserService.getInstance().getPairingStatus(USER)).toEqual({ status: 'consumed', deviceName: 'Pixel' });
                expect(UserService.getInstance().consumePairingToken(token, 'Other phone')).toEqual({ reason: 'used' });

                jest.setSystemTime(new Date('2026-10-15T10:03:00Z'));
                expect(UserService.getInstance().getPairingStatus(USER)).toEqual({ status: 'none' });
            } finally {
                jest.useRealTimers();
            }
        });

        it('invalidates the previous token when the user mints again', () => {
            const first = UserService.getInstance().createPairingToken(USER);
            const second = UserService.getInstance().createPairingToken(USER);

            expect(UserService.getInstance().consumePairingToken(first.token, 'Pixel')).toEqual({ reason: 'invalid' });
            expect(UserService.getInstance().consumePairingToken(second.token, 'Pixel')).toEqual({ userId: USER, tenant: undefined });
        });

        it('keeps one live token per user, not one per instance', () => {
            const mine = UserService.getInstance().createPairingToken(USER);
            UserService.getInstance().createPairingToken(OTHER_USER);

            expect(UserService.getInstance().consumePairingToken(mine.token, 'Pixel')).toEqual({ userId: USER, tenant: undefined });
        });

        it('invalidates the token on cancel', () => {
            const { token } = UserService.getInstance().createPairingToken(USER);
            UserService.getInstance().cancelPairingToken(USER);

            expect(UserService.getInstance().getPairingStatus(USER)).toEqual({ status: 'none' });
            expect(UserService.getInstance().consumePairingToken(token, 'Pixel')).toEqual({ reason: 'invalid' });
        });

        it('is no access token', () => {
            const { token } = UserService.getInstance().createPairingToken(USER);

            expect(() => UserService.getInstance().verifyAccessToken(token)).toThrow();
        });
    });


    describe('verifyRefreshToken', () => {
        const USER = 'Content__system__users.5e46457051e6aab371eca111';
        const DEVICE = 'Content__system__userDevicesLoggedIn.5e46457051e6aab371eca222';

        const sign = (claims: Record<string, unknown>) => jwt.sign({ id: USER, ...claims }, Configs.getServerConfigs().jwtSecret, { expiresIn: 3600 });
        const refreshToken = (claims: Record<string, unknown> = {}) => sign({ jti: crypto.randomUUID(), ...claims });
        const digest = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

        const storeUser = (values: Record<string, unknown> = {}) => {
            test.mocks.MongoAdapter.findDocumentById.mockResolvedValue({
                _hid: USER,
                email: 'me@example.com',
                password: '$2a$08$VvBZAsxInbLN48fWVIvBh.Of0CGtqKaGTHcgICj.LAp01xpbN7NkO',
                language: 'en',
                roles: ['Content__system__roles.5e46457051e6aab371eca333'],
                ...systemFieldsValues,
                ...values,
            });
        };
        const whitelist = (...tokens: Array<string>) => {
            test.mocks.MongoAdapter.findDocuments.mockResolvedValue(
                tokens.map((token) => ({ _hid: DEVICE, refreshToken: Bcrypt.hashSync(digest(token), 4) })),
            );
        };

        it('accepts a whitelisted refresh token and names its device', async () => {
            const token = refreshToken();
            storeUser();
            whitelist(token);

            const verified = await UserService.getInstance().verifyRefreshToken(token);

            expect(verified?.user._hid.toString()).toBe(USER);
            expect(verified?.deviceHid).toBe(DEVICE);
            expect(verified?.src).toBeUndefined();
        });

        it('carries the source of a paired session', async () => {
            const token = refreshToken({ src: 'pair' });
            storeUser();
            whitelist(token);

            expect((await UserService.getInstance().verifyRefreshToken(token))?.src).toBe('pair');
        });

        it('rejects an access token', async () => {
            const token = sign({ access: true, jti: crypto.randomUUID() });
            storeUser();
            whitelist(token);

            expect(await UserService.getInstance().verifyRefreshToken(token)).toBeUndefined();
        });

        it('rejects an app-bound token', async () => {
            const token = refreshToken({ sid: 'shipping' });
            storeUser();
            whitelist(token);

            expect(await UserService.getInstance().verifyRefreshToken(token)).toBeUndefined();
        });

        it('rejects a token without jti', async () => {
            const token = sign({});
            storeUser();
            whitelist(token);

            expect(await UserService.getInstance().verifyRefreshToken(token)).toBeUndefined();
        });

        it('rejects a token signed with another secret', async () => {
            const token = jwt.sign({ id: USER, jti: crypto.randomUUID() }, 'another secret', { expiresIn: 3600 });
            storeUser();
            whitelist(token);

            expect(await UserService.getInstance().verifyRefreshToken(token)).toBeUndefined();
        });

        it('rejects a token whose device is not whitelisted (logged out under Devices)', async () => {
            const token = refreshToken();
            storeUser();
            whitelist(refreshToken());

            expect(await UserService.getInstance().verifyRefreshToken(token)).toBeUndefined();
        });

        it('rejects the token of a deleted user', async () => {
            const token = refreshToken();
            storeUser({ deleted: true });
            whitelist(token);

            expect(await UserService.getInstance().verifyRefreshToken(token)).toBeUndefined();
        });

        it('rejects the token of a user that does not exist', async () => {
            const token = refreshToken();
            test.mocks.MongoAdapter.findDocumentById.mockRejectedValue(new NotFoundError({ message: 'not found' }));
            whitelist(token);

            expect(await UserService.getInstance().verifyRefreshToken(token)).toBeUndefined();
        });

        it('rethrows a failed user load instead of refusing the token (database down)', async () => {
            const token = refreshToken();
            test.mocks.MongoAdapter.findDocumentById.mockRejectedValue(new Error('connection lost'));
            whitelist(token);

            await expect(UserService.getInstance().verifyRefreshToken(token)).rejects.toThrow('connection lost');
            await expect(UserService.getInstance().logoutRefreshToken(token)).rejects.toThrow('connection lost');
        });

        it('rethrows a failed device lookup instead of refusing the token', async () => {
            const token = refreshToken();
            storeUser();
            test.mocks.MongoAdapter.findDocuments.mockRejectedValue(new Error('connection lost'));

            await expect(UserService.getInstance().verifyRefreshToken(token)).rejects.toThrow('connection lost');
        });

        it('still refreshes when the expired-device cleanup fails', async () => {
            const token = refreshToken();
            storeUser();
            whitelist(token);
            const purge = jest.spyOn(MongoAdapter.getInstance(), 'deleteDocumentHard').mockRejectedValue(new Error('connection lost'));

            try {
                const refreshed = await UserService.getInstance().refreshAccessToken(token);

                expect(purge).toHaveBeenCalledTimes(1);
                expect(UserService.getInstance().verifyAccessToken(refreshed?.accessToken ?? '').id).toBe(USER);
            } finally {
                purge.mockRestore();
            }
        });

        it('refreshes a paired session into an access token that keeps its source', async () => {
            const token = refreshToken({ src: 'pair' });
            storeUser();
            whitelist(token);
            const purge = jest.spyOn(MongoAdapter.getInstance(), 'deleteDocumentHard').mockResolvedValue(undefined);

            try {
                const refreshed = await UserService.getInstance().refreshAccessToken(token);

                expect(UserService.getInstance().verifyAccessToken(refreshed?.accessToken ?? '')).toEqual({ id: USER, sid: undefined, src: 'pair' });
            } finally {
                purge.mockRestore();
            }
        });

        it('logs out by removing the device row, and refuses a token that no longer holds', async () => {
            const token = refreshToken();
            storeUser();
            whitelist(token);
            const remove = jest.spyOn(MongoAdapter.getInstance(), 'deleteDocumentHardById').mockResolvedValue(undefined);

            try {
                expect(await UserService.getInstance().logoutRefreshToken(token)).toBe(true);
                expect(remove).toHaveBeenCalledWith('system__userDevicesLoggedIn', DEVICE);

                whitelist();
                expect(await UserService.getInstance().logoutRefreshToken(token)).toBe(false);
                expect(remove).toHaveBeenCalledTimes(1);
            } finally {
                remove.mockRestore();
            }
        });
    });


    describe('loginAccessToken for a paired phone', () => {
        let purge: ReturnType<typeof jest.spyOn>;

        beforeEach(() => {
            test.spy(ContentService.getInstance(), "create");
            purge = jest.spyOn(MongoAdapter.getInstance(), 'deleteDocumentHard').mockResolvedValue(undefined);
        });

        afterEach(() => {
            purge.mockRestore();
            nconf.clear('app:mobile');
        });

        const login = () => {
            const user = test.createUser(ContentGenerator.users.user());
            return UserService.getInstance().loginAccessToken({ user, deviceName: 'App: Pixel', remember: true, source: 'pair' });
        };

        it('lasts sessionDays (default 90) and signs src into both tokens', async () => {
            const before = Date.now();
            const tokens = await login();

            const days = (tokens.refreshExpiresAt.getTime() - before) / 86_400_000;
            expect(days).toBeGreaterThanOrEqual(90 - 0.001);
            expect(days).toBeLessThan(90 + 0.001);

            const refreshClaims = jwt.decode(tokens.refreshToken) as { src?: string; exp: number; iat: number };
            expect(refreshClaims.src).toBe('pair');
            expect(refreshClaims.exp - refreshClaims.iat).toBe(90 * 86_400);
            expect(UserService.getInstance().verifyAccessToken(tokens.accessToken).src).toBe('pair');

            const device = test.mocks.ContentService.create.mock.calls[0][0];
            expect(device.values.device).toBe('App: Pixel');
            expect(new Date(device.values.expires).getTime()).toBe(tokens.refreshExpiresAt.getTime());
        });

        it('honours app.mobile.sessionDays, also as an env string', async () => {
            nconf.set('app:mobile:sessionDays', '30');

            const tokens = await login();

            const refreshClaims = jwt.decode(tokens.refreshToken) as { exp: number; iat: number };
            expect(refreshClaims.exp - refreshClaims.iat).toBe(30 * 86_400);
        });

        it('keeps sessionDays out of the settings sent to the browser', () => {
            nconf.set('app:mobile', { name: 'herp', ssid: 'office', localUrl: 'https://herp.his/api', sessionDays: 30 });

            expect(Configs.getMobileConfig()).toEqual({ name: 'herp', ssid: 'office', localUrl: 'https://herp.his/api' });
        });
    });
});
