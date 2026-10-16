import type { IValues } from '../fields/BaseCollection.js';
import type { IRole } from './Role.js';
import type { IUser } from './User.js';
import MongoAdapter from '../../adapters/MongoAdapter.js';
import ContentSchema from '../content/ContentSchema.js';
import ContentService from '../content/ContentService.js';
import { ValidationMode } from '../schemas/ISchema.js';
import FilterService from '../filters/FilterService.js';
import Role from './Role.js';
import User from './User.js';
import jwt from "jsonwebtoken";
import * as Configs from '../../serverconfig/index.js';;
import { addSeconds } from "date-fns";
import Bcrypt from "bcryptjs";
import _ from 'lodash';
import crypto from 'crypto';
import EventLogService from "../eventLogs/EventLogService.js";
import { hidOf } from "../utils/helper.js";
import HerpId from "../utils/idProvider/IdProvider.js";

const userCollectionName = 'system__users';
const rolesCollectionName = 'system__roles';

/** What a verified access token says (see UserService.verifyAccessToken). */
export interface IAccessTokenClaims {
    /** The id of the user the token authenticates. */
    id: string;
    /** Set on an embedded token: the app whose api (`/apps/<sid>/api`) the token is bound to. */
    sid?: string;
}

/**
 * Service singleton to work with content
 *
 * @class ContentService
 */
class UserService {
    private static instance: UserService;

    private _userSchema: ContentSchema;
    private _roleSchema: ContentSchema;
    private _userDevicesSchema: ContentSchema;
    private _userApiKeysSchema: ContentSchema;

    /**
     * Creates an instance of ContentService.
     * @memberof ContentService
     */
    private constructor() {
        // creates Content instances from all available entities
        const contents: Array<ContentSchema> = ContentService.getInstance().getContentSchemas();
        this._userSchema = contents.find((item) => item.bundle.toString() === 'system' && item.entity === 'users');
        this._roleSchema = contents.find((item) => item.bundle.toString() === 'system' && item.entity === 'roles');
        this._userDevicesSchema = contents.find((item) => item.bundle.toString() === 'system' && item.entity === 'userDevicesLoggedIn');
        this._userApiKeysSchema = contents.find((item) => item.bundle.toString() === 'system' && item.entity === 'userApiKeys');
    }

    public static getInstance(): UserService {
        if (!UserService.instance) {
            UserService.instance = new UserService();
        }

        return UserService.instance;
    }

    /**
     * Users by hid, held for a few seconds. Every authenticated request loads
     * its user (a document read plus a full schema build) and then resolves
     * each role again; with dozens of requests per page that is the same
     * user dozens of times. The entry is a promise so concurrent requests of
     * one user share one load. Dropped on any write to users or roles — on
     * the content bus (resolver writes) and by this service's own writes.
     */
    private _userCache = new Map<string, { user: Promise<User>; expires: number }>();
    private static readonly USER_CACHE_TTL_MS = 15_000;
    private _cacheInvalidationRegistered = false;

    private _registerCacheInvalidation(): void {
        if (this._cacheInvalidationRegistered) return;
        this._cacheInvalidationRegistered = true;
        const clear = () => { this.clearUserCache(); };
        EventLogService.getInstance().on(["content", "system", "users"], ["create", "update", "delete"], clear);
        EventLogService.getInstance().on(["content", "system", "roles"], ["create", "update", "delete"], clear);
    }

    /** Forgets every cached user; the next request loads it fresh. */
    public clearUserCache(): void {
        this._userCache.clear();
    }

    async getUserById(id: string): Promise<User> {
        this._registerCacheInvalidation();
        const cached = this._userCache.get(id);
        if (cached && cached.expires > Date.now()) {
            return cached.user;
        }

        const load = this._loadUserById(id);
        this._userCache.set(id, { user: load, expires: Date.now() + UserService.USER_CACHE_TTL_MS });
        // A failed load (unknown user, database down) must not be served again.
        load.catch(() => { this._userCache.delete(id); });
        return load;
    }

    private async _loadUserById(id: string): Promise<User> {
        // User fetched from mongodb
        const mongoDbResult: IValues = await MongoAdapter.getInstance().findDocumentById(userCollectionName, id);

        const user = this._userSchema.build(mongoDbResult, undefined, { validationMode: ValidationMode.saveLoad });
        const userData = user.values as IUser;

        return new User(userData, this._userSchema);
    }

    async getUserByEmail(email: string): Promise<User> {
        // User fetched from mongodb
        const filter = FilterService.getInstance().getFilterSchema(this._userSchema).build({fields: {email: {$eq: email}}});
        const mongoDbResults: Array<IValues> = await MongoAdapter.getInstance().findDocuments(userCollectionName, this._userSchema, { filter });

        if (mongoDbResults.length !== 1) {
            throw new Error('No user available');
        }

        const user = this._userSchema.build(mongoDbResults[0], undefined, { validationMode: ValidationMode.saveLoad });
        const userData = user.values as IUser;

        return new User(userData, this._userSchema);
    }

    /**
     * Whether a user with this email exists.
     *
     * {@link getUserByEmail} throws when there is none, which makes it unusable as a question — and
     * the app subsystem has one worth asking before it starts writing: an installed app
     * whose own user has gone missing cannot have its permissions refreshed, and finding that out
     * halfway through an update means the update stops with the configuration already applied.
     */
    async hasUserWithEmail(email: string): Promise<boolean> {
        const filter = FilterService.getInstance().getFilterSchema(this._userSchema).build({fields: {email: {$eq: email}}});
        const mongoDbResults: Array<IValues> = await MongoAdapter.getInstance().findDocuments(userCollectionName, this._userSchema, { filter });

        return mongoDbResults.length === 1;
    }

    /**
     * Take an app's access away while keeping its identity.
     *
     * Every app-typed user under the address loses what lets it authenticate: each api key it
     * issued is soft-deleted (authentication reads the `deleted` flag), and its password is replaced
     * by one nobody knows, because a fresh install once handed the app the real one. The user and
     * its own role stay — everything the app created still names its author, an operator's extra
     * grants survive, and a reinstall adopts the same hid, refreshes the role and mints a new key
     * rather than starting an identity over.
     *
     * Only `userType: app` accounts are touched — the same protection the install's reuse path
     * carries: the address is derived from an attacker-choosable manifest name, and a staff account
     * under it is never the app subsystem's to lock out. All matches are taken, not exactly one,
     * so strays of installs older than the reuse logic lose their keys too.
     *
     * @returns how many users lost their access
     */
    public async revokeAppUserAccess(email: string): Promise<number> {
        const filter = FilterService.getInstance().getFilterSchema(this._userSchema).build({fields: {email: {$eq: email}}});
        const users: Array<IValues> = await MongoAdapter.getInstance().findDocuments(userCollectionName, this._userSchema, { filter });
        const apiKeysCollection = this._userApiKeysSchema.name.replace("Content__", "");

        // "Not there any more" is done; every OTHER failure must propagate, because a key whose
        // deletion silently failed would stay a working credential.
        const deleteIfPresent = async (collection: string, id: string): Promise<void> => {
            try {
                await MongoAdapter.getInstance().deleteDocumentById(collection, id);
            } catch (error) {
                // deleteDocumentById trips over the missing document's null result — that one
                // case is success for an uninstall, not an error.
                if (error instanceof TypeError) {
                    return;
                }
                throw error;
            }
        };

        let revoked = 0;
        for (const userData of users) {
            const userTypes = userData.userType;
            if (!Array.isArray(userTypes) || !userTypes.includes('app')) {
                continue;
            }

            const userHid = String(userData._hid);

            const keyFilter = FilterService.getInstance().getFilterSchema(this._userApiKeysSchema).build({fields: {createdBy: {$eq: userHid}}});
            const keys: Array<IValues> = await MongoAdapter.getInstance().findDocuments(apiKeysCollection, this._userApiKeysSchema, { filter: keyFilter });
            for (const key of keys) {
                await deleteIfPresent(apiKeysCollection, String(key._hid));
            }

            // The password field hashes a plain value on build, so what lands in the record is a
            // hash of something that was never written down anywhere.
            const scrambled = this._userSchema.build(
                { ...userData, password: crypto.randomBytes(32).toString('hex'), updatedAt: new Date() },
                undefined,
                { validationMode: ValidationMode.saveLoad },
            );
            await MongoAdapter.getInstance().updateDocumentById(userCollectionName, userHid, scrambled);
        this.clearUserCache();
            revoked += 1;
        }

        return revoked;
    }

    /**
     * How many users carry this email.
     *
     * Apart from {@link hasUserWithEmail} because a caller about to *reuse* a user has to tell the
     * three answers apart: none (create one), exactly one (reuse it), several (refuse — duplicates
     * from old failed installs need cleaning up, and quietly creating another would bury the
     * problem deeper).
     */
    async countUsersWithEmail(email: string): Promise<number> {
        const filter = FilterService.getInstance().getFilterSchema(this._userSchema).build({fields: {email: {$eq: email}}});
        const mongoDbResults: Array<IValues> = await MongoAdapter.getInstance().findDocuments(userCollectionName, this._userSchema, { filter });

        return mongoDbResults.length;
    }

    async getRoleById(id: string): Promise<Role> {
        const mongoDbResult: IValues = await MongoAdapter.getInstance().findDocumentById(rolesCollectionName, id);

        const role = this._roleSchema.build(mongoDbResult);
        const roleData = role.values as IRole;

        return new Role(roleData, this._roleSchema);
    }

    getRoleByData(data: IValues): Role {
        const role = this._roleSchema.build(data);
        const roleData = role.values as IRole;
        return new Role(roleData, this._roleSchema);
    }

    /**
     * Creates a new User
     *
     * @param {IUser} data
     * @return {*}
     * @memberof UserService
     */
    public async createUser(data: IUser, options: {creatorUserId?: string, permissions?: IRole["permissions"]} = {}) {
        const { creatorUserId, permissions } = options;

        const userRole = await this.createRole(
            {
                permissions: [
                    { 
                        label: "Menu",
                        schema: "Menu",
                        actions: ["read"],
                        type: "allow",
                    },
                    ...permissions ? permissions : [],
                ],
                title: data.username,
                type: "user",
            }, 
            creatorUserId ? creatorUserId : data.createdBy.toString(),
        );

        const date = new Date();
        const newUser = this._userSchema.build({
            ...data,
            roles: [
                userRole._hid.toString(),
                ...data.roles,
            ],
            ... creatorUserId ? {
                createdBy: creatorUserId.toString(),
                updatedBy: creatorUserId.toString(),
                createdAt: date,
                updatedAt: date,
            } : {

            },

        });
        this.clearUserCache();
        return await ContentService.getInstance().create(newUser) as User;
    }

    /**
     * Creates a new Role
     *
     * @param {IRole} data
     * @param {string} userId
     * @return {*}
     * @memberof UserService
     */
    /**
     * Replace the permissions of an app's own role.
     *
     * An update may ask for more than the installation did, and the operator approves that in the
     * review — but createUser was the only place that ever set permissions, so an installed app
     * was stuck with what it asked for on the day it was installed.
     *
     * Only the app's *own* role is touched: createUser puts it at the head of the user's role
     * list, and anything an operator granted on top lives in other roles that stay untouched. The
     * Menu read grant createUser adds is re-applied, so replacing the set does not silently take it
     * away.
     *
     * @returns whether anything changed
     */
    public async setAppRolePermissions(email: string, permissions: IRole["permissions"]): Promise<boolean> {
        const user = await this.getUserByEmail(email);
        const roleId = String(user.roles[0] ?? '');
        if (!roleId) {
            throw new Error(`The app user ${email} has no own role to grant permissions on`);
        }

        const role = await ContentService.getInstance().getByNameAndId({ bundle: 'system', entity: 'roles', id: roleId });
        const wanted = [
            { label: "Menu", schema: "Menu", actions: ["read"], type: "allow" },
            ...permissions ?? [],
        ];

        // Rewriting an unchanged set would churn the record and its updatedAt for nothing — and the
        // common update asks for exactly what it asked for last time.
        if (JSON.stringify(role.values.permissions) === JSON.stringify(wanted)) {
            return false;
        }

        const updated = this._roleSchema.build({ ...role.values, permissions: wanted, updatedAt: new Date() });
        await ContentService.getInstance().update(roleId, updated);
        this.clearUserCache();
        return true;
    }


    public async createRole(data: IRole, creatorUserId: string) {
        const date = new Date();
        const newRole = this._roleSchema.build({
            title: data.title,
            type: data.type,
            permissions: data.permissions,
            createdBy: creatorUserId,
            updatedBy: creatorUserId,
            createdAt: date,
            updatedAt: date,
        });
        this.clearUserCache();
        return await ContentService.getInstance().create(newRole) as Role;
    }


    public async loginAccessToken(data: {deviceName?: string, user: User, remember?: boolean}): Promise<{accessToken: string, refreshToken: string}> {
        const {user, remember} = data;

        const deviceName = data.deviceName ? data.deviceName : "Unknown Device";
        const refreshExpiry = !!remember
                                ? Configs.getServerConfigs().jwtRefreshExpiration
                                :8 * 60 * 60; // limit a session to 8 hours

        const refreshToken = jwt.sign({id: user.id.toString(), jti: crypto.randomUUID()}, Configs.getServerConfigs().jwtSecret, {expiresIn: refreshExpiry});
        const accessToken = jwt.sign({id: user.id.toString(), access: true}, Configs.getServerConfigs().jwtSecret, {expiresIn: Configs.getServerConfigs().jwtAccessExpiration});

        const refreshTokenDigest = crypto.createHash('sha256').update(refreshToken).digest('hex');
        const device = this._userDevicesSchema.build({
            device: deviceName,
            refreshToken: refreshTokenDigest,
            expires: addSeconds(new Date(), refreshExpiry),
            createdBy: user.values, 
            updatedBy: user.values, 
            createdAt: new Date(), 
            updatedAt: new Date(), 
        });

        // Create a new entry
        await ContentService.getInstance().create(device);
        
        // Remove all expired logins and deleted ones
        await MongoAdapter.getInstance().deleteDocumentHard(this._userDevicesSchema.name.replace("Content__", ""), FilterService.getInstance().getFilterSchema(this._userDevicesSchema).build({fields: {deleted: {$eq: true}}} ));
        
        return {accessToken, refreshToken};
    }

    public async refreshAccessToken(data: {deviceName?: string, refreshToken: string, user: User}): Promise<{accessToken: string, refreshToken: string}> {
        const {user, refreshToken} = data;

        // remove expired tokens
        await MongoAdapter.getInstance().deleteDocumentHard(this._userDevicesSchema.name.replace("Content__", ""), FilterService.getInstance().getFilterSchema(this._userDevicesSchema).build({fields: {expires: {$lt: new Date()}}} ));

        // verify
        try {
            jwt.verify(refreshToken, Configs.getServerConfigs().jwtSecret);
        } catch (e) {
            return;
        }

        // check refreshToken against whitelist
        const refreshTokenDigest = crypto.createHash('sha256').update(refreshToken).digest('hex');
        const userFilter = FilterService.getInstance().getFilterSchema(this._userDevicesSchema).build({fields: {createdBy: {$eq: user._hid.toString()}}});
        const availableToken = await MongoAdapter
            .getInstance()
            .findDocuments(
                this._userDevicesSchema.name.replace("Content__", ""),
                this._userDevicesSchema,
                {
                    filter: userFilter,
                });

        for (const token of availableToken) {
            if (token?.refreshToken && _.isString(token.refreshToken) && Bcrypt.compareSync(refreshTokenDigest, token.refreshToken)) {
                const accessToken = jwt.sign({id: user.id.toString(), access: true}, Configs.getServerConfigs().jwtSecret, {expiresIn: Configs.getServerConfigs().jwtAccessExpiration});
                return {accessToken, refreshToken};
            }
        }
    }

    /**
     * Checks a token the way every authenticated entry point does — the REST authenticators
     * (plugins/jwt.ts) and the websocket namespaces (NamespaceSocket): the signature must hold, the
     * token must not have expired, and it must be an access token. The refresh token is signed
     * without `access`; it only buys a new access token at /api/users/refresh and authenticates
     * nothing on its own. Throws when the token does not qualify; the caller loads the user the
     * claims name (getUserById), so a failed load stays apart from a refused token.
     */
    public verifyAccessToken(token: string): IAccessTokenClaims {
        const claims = jwt.verify(token, Configs.getServerConfigs().jwtSecret) as string | { id?: unknown; access?: unknown; sid?: unknown };
        if (typeof claims === "string" || claims.access !== true || typeof claims.id !== "string") {
            throw new Error("unauthorized");
        }
        return { id: claims.id, sid: typeof claims.sid === "string" ? claims.sid : undefined };
    }

    public async logoutRefreshToken(data: {refreshToken: string, user: User}) {
        const {user, refreshToken} = data;

        // check refreshToken against whitelist
        const refreshTokenDigest = crypto.createHash('sha256').update(refreshToken).digest('hex');
        const availableToken = await MongoAdapter
        .getInstance()
        .findDocuments(
            this._userDevicesSchema.name.replace("Content__", ""),
            this._userDevicesSchema,
            {
                filter: FilterService.getInstance().getFilterSchema(this._userDevicesSchema).build({fields: {createdBy: {$eq: user._hid.toString()}}})
            });

        for (const token of availableToken) {
            if (token?.refreshToken && _.isString(token.refreshToken) && Bcrypt.compareSync(refreshTokenDigest, token.refreshToken)) {

                // remove expired tokens
                await MongoAdapter
                .getInstance()
                .deleteDocumentHardById(this._userDevicesSchema.name.replace("Content__", ""), String(token._hid));
            }
        }
    }


    public async getApiKeyData(data: {keyId: string}): Promise<{secret: string, name: string, _hid: string, user: User}> {
        const {keyId} = data;


        // get api key entry by keyId
        const apiKey = await MongoAdapter
            .getInstance()
            .findDocumentById(
                this._userApiKeysSchema.name.replace("Content__", ""), 
                keyId,
                null,
                {
                    paths: [["createdBy"]],
                });

        if (apiKey.deleted) {
            throw Error("Unauthenticated");
        }

        // The key's owner may be soft-deleted while the key itself survived (an uninstall that
        // died between the two writes). The populate does not filter deleted documents, so the
        // gate has to look — a credential must never outlive the identity it authenticates.
        if ((apiKey.createdBy as IValues | undefined)?.deleted === true) {
            throw Error("Unauthenticated");
        }

        const user = this._userSchema.build(apiKey.createdBy as IValues, undefined, { validationMode: ValidationMode.saveLoad });
        const userData = user.values as IUser;

        return {
            ...apiKey as {secret: string, name: string, _hid: string},
            user: new User(userData, this._userSchema),
        };
    }

    /**
     * What decides whether an api key may be used through the herp Cloud tunnel: its owner and its
     * `cloudAccess` flag, which only the privileged set (guardedEntities). Undefined for an unknown
     * or deleted key. A plain read of the key record: the signature check has loaded its owner already.
     */
    public async getApiKeyCloudAccess(keyId: string): Promise<{ ownerHid: string, cloudAccess: boolean } | undefined> {
        let apiKey: IValues | undefined;
        try {
            apiKey = await MongoAdapter
                .getInstance()
                .findDocumentById(this._userApiKeysSchema.name.replace("Content__", ""), keyId);
        } catch {
            return undefined;
        }
        if (!apiKey || apiKey.deleted === true) {
            return undefined;
        }
        // Stored, the owner reference is the user's ObjectId; only a populated one names its hid.
        const owner = String(apiKey.createdBy ?? "");
        const ownerHid = hidOf(apiKey.createdBy) || (/^[0-9a-f]{24}$/.test(owner) ? new HerpId(this._userSchema.name, owner).toString() : "");
        return { ownerHid, cloudAccess: apiKey.cloudAccess === true };
    }
}

// Singleton export
export default UserService;
