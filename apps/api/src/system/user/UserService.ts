import type { IValues } from '../fields/BaseCollection.js';
import type { IRole } from './Role.js';
import type { IUser } from './User.js';
import type { IPairingStatus } from 'herp-types';
import { DEFAULT_USER_ROLE_HID, DEFAULT_USER_ROLE_TITLE, hidHex, isHidHex, toHid, typeMemberOf } from 'herp-types';
import MongoAdapter from '../../adapters/MongoAdapter.js';
import ContentSchema from '../content/ContentSchema.js';
import ContentService from '../content/ContentService.js';
import { ValidationMode } from '../schemas/ISchema.js';
import FilterService from '../filters/FilterService.js';
import Role from './Role.js';
import User from './User.js';
import jwt from "jsonwebtoken";
import * as Configs from '../../serverconfig/index.js'; ;
import { addSeconds } from "date-fns";
import Bcrypt from "bcryptjs";
import _ from 'lodash';
import crypto from 'crypto';
import EventLogService from "../eventLogs/EventLogService.js";
import NotFoundError from "../systemLogMessages/NotFoundError.js";
import { hidOf } from "../utils/helper.js";
import Resolver from "../resolver/Resolver.js";
import { apiKeySecretOf } from "../secrets/apiKeySecrets.js";

/**
 * @file User and session service: user and role creation, the default user role (found by its
 * fixed hid, permissions added to it), the user cache, api-key lookup (including
 * whether a key may be used through the herp Cloud tunnel, and the key an app holds, which the core
 * signs its calls to the app with), and the device sessions behind every
 * login — access and refresh tokens, the device whitelist (`userDevicesLoggedIn`), refresh-token
 * verification (revoked devices and deleted users refused, transient errors rethrown) and the
 * in-memory one-time pairing tokens for phones (sha256 digest, 120 s, one live token per user,
 * consumed once). Neither the access nor the refresh check takes a delegated user token (`act`, see
 * apps/delegation/userDelegation).
 */

const userCollectionName = 'system__users';
const rolesCollectionName = 'system__roles';

/**
 * The Mongo collection of a content schema. It is the content type without its `Content` family,
 * such as `system__userApiKeys`. A content schema name always has that family. The fallback only
 * keeps the result a string.
 */
function collectionOf(schema: ContentSchema): string {
    return typeMemberOf(schema.name) ?? schema.name;
}

/** How a session came about, signed into its tokens as the claim `src`. `pair`: a phone that
 *  exchanged a pairing token (see DeviceSessionResolver.pair). Absent on a password login. */
export type SessionSource = "pair";

/** What a verified access token says (see UserService.verifyAccessToken). */
export interface IAccessTokenClaims {
    /** The id of the user the token authenticates. */
    id: string;
    /** Set on an embedded token: the app whose api (`/apps/<sid>/api`) the token is bound to. */
    sid?: string;
    /** How the session the token belongs to came about. */
    src?: SessionSource;
}

/** Which credential authenticated a request (set by plugins/apiKey.ts, plugins/jwt.ts and plugins/delegatedUser.ts). */
export type RequestCredential =
    | { kind: "apiKey" }
    | { kind: "accessToken"; /** The session was created by pairing a phone. */ paired: boolean }
    | { kind: "delegated"; /** Hid of the app record acting as the user (signature + token). */ app: string; /** When its token expires (epoch seconds); a token minted on from it never outlives it. */ expiresAt: number };

/** A refresh token that still holds: signed, a whitelisted device, a user that exists. */
export interface IVerifiedRefreshToken {
    user: User;
    /** The `userDevicesLoggedIn` row the token is whitelisted by. */
    deviceHid: string;
    src?: SessionSource;
}

/** A pending or consumed pairing token, keyed by the sha256 digest of the token. */
interface IPairingEntry {
    userId: string;
    tenant?: string;
    /** Epoch milliseconds. A consumed entry stays until then so the browser can see its status. */
    expiresAt: number;
    consumed?: { deviceName: string };
}

export type PairingRefusal = "invalid" | "used";

/** Seconds a pairing token lives. */
export const PAIRING_TOKEN_TTL_SECONDS = 120;
/** Seconds a consumed pairing token's status stays readable at least, so the browser still sees a pairing from the code's last seconds. */
export const PAIRING_STATUS_GRACE_SECONDS = 60;

function sha256(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex');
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
        if (this._cacheInvalidationRegistered) { return; }
        this._cacheInvalidationRegistered = true;
        // One callback per source: EventLogService.on dedupes by callback, so a shared callback
        // would keep only the last source and user writes would no longer drop the cache.
        EventLogService.getInstance().on(["content", "system", "users"], ["create", "update", "delete"], () => { this.clearUserCache(); });
        EventLogService.getInstance().on(["content", "system", "roles"], ["create", "update", "delete"], () => { this.clearUserCache(); });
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
        const apiKeysCollection = collectionOf(this._userApiKeysSchema);

        // "Not there any more" is done; every OTHER failure must propagate, because a key whose
        // deletion silently failed would stay a working credential.
        const deleteIfPresent = async (collection: string, id: string): Promise<void> => {
            try {
                await MongoAdapter.getInstance().deleteDocumentById(collection, id);
            } catch (error) {
                // deleteDocumentById answers a missing document with NotFoundError — that one
                // case is success for an uninstall, not an error.
                if (error instanceof NotFoundError) {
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
                Resolver.invalidate(String(key._hid));
            }

            // The password field hashes a plain value on build, so what lands in the record is a
            // hash of something that was never written down anywhere.
            const scrambled = this._userSchema.build(
                { ...userData, password: crypto.randomBytes(32).toString('hex'), updatedAt: new Date() },
                undefined,
                { validationMode: ValidationMode.saveLoad },
            );
            await MongoAdapter.getInstance().updateDocumentById(userCollectionName, userHid, scrambled);
            // Written past the content events that would invalidate the Resolver's copies.
            Resolver.invalidate(userHid);
            this.clearUserCache();
            revoked += 1;
        }

        return revoked;
    }

    /**
     * The api key an app holds, for the core to sign its calls to the app with. It is the newest
     * live key of the one app-typed user under the address, with the hex id the install handed over
     * and its secret. Other users under the address (a person) do not count. Nothing comes back when
     * there is no app user, when two app users hold the address, or when it has no key.
     */
    async getAppApiKey(email: string): Promise<{ keyId: string, secret: string } | undefined> {
        const filter = FilterService.getInstance().getFilterSchema(this._userSchema).build({fields: {email: {$eq: email}}});
        const users: Array<IValues> = await MongoAdapter.getInstance().findDocuments(userCollectionName, this._userSchema, { filter });
        const appUsers = users.filter((user) => Array.isArray(user.userType) && user.userType.includes('app'));
        if (appUsers.length !== 1) {
            return undefined;
        }
        const userHid = String(appUsers[0]._hid);
        const keyFilter = FilterService.getInstance().getFilterSchema(this._userApiKeysSchema).build({fields: {createdBy: {$eq: userHid}}});
        const keys: Array<IValues> = await MongoAdapter.getInstance().findDocuments(collectionOf(this._userApiKeysSchema), this._userApiKeysSchema, { filter: keyFilter });
        const newest = _.maxBy(keys.filter((key) => key.deleted !== true), (key) => new Date(String(key.createdAt ?? 0)).getTime() || 0);
        if (!newest) {
            return undefined;
        }
        const secret = await apiKeySecretOf(newest);
        return secret ? { keyId: hidHex(String(newest._hid)), secret } : undefined;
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
        // Users read their roles through the Resolver, whose cache only an event invalidates —
        // and this write sends none.
        Resolver.invalidate(roleId);
        this.clearUserCache();
        return true;
    }


    /**
     * The default user role of this installation: the role of the fixed hid every new installation
     * creates (DEFAULT_USER_ROLE_HID), or on an installation older than that hid the system role
     * titled "User". Undefined when there is neither.
     */
    public async getDefaultUserRole(): Promise<Role | undefined> {
        const byHid: IValues | null | undefined = await MongoAdapter.getInstance().findDocumentById(rolesCollectionName, DEFAULT_USER_ROLE_HID);
        if (byHid) {
            return this.getRoleByData(byHid);
        }
        const filter = FilterService.getInstance().getFilterSchema(this._roleSchema).build({
            fields: { type: { $eq: "system" }, title: { $eq: DEFAULT_USER_ROLE_TITLE } },
        });
        const older: Array<IValues> = await MongoAdapter.getInstance().findDocuments(rolesCollectionName, this._roleSchema, { filter });
        return older.length ? this.getRoleByData(older[0]) : undefined;
    }

    /**
     * Adds permissions to the default user role, the ones it does not have yet. Nothing is taken
     * away and nothing is granted twice, so what an operator changed on the role stays.
     *
     * @returns `granted` when something was added, `unchanged` when the role had all of it,
     *          `noRole` when this installation has no default user role
     */
    public async grantDefaultUserRolePermissions(permissions: IRole["permissions"]): Promise<"granted" | "unchanged" | "noRole"> {
        const role = await this.getDefaultUserRole();
        if (!role) {
            return "noRole";
        }
        const signature = (permission: IRole["permissions"][number]): string => JSON.stringify([
            permission.type, permission.schema, permission.actions, permission.fields ?? null, permission.filter ?? null,
        ]);
        const present = new Set((role.permissions ?? []).map(signature));
        const missing = permissions.filter((permission) => !present.has(signature(permission)));
        if (missing.length === 0) {
            return "unchanged";
        }

        const roleId = String(role.values._hid);
        const updated = this._roleSchema.build({ ...role.values, permissions: [...(role.permissions ?? []), ...missing], updatedAt: new Date() });
        await ContentService.getInstance().update(roleId, updated);
        // As in setAppRolePermissions: roles are read through the Resolver, whose cache only an
        // event invalidates, and this write sends none.
        Resolver.invalidate(roleId);
        this.clearUserCache();
        return "granted";
    }


    public async createRole(data: IRole, creatorUserId: string) {
        const date = new Date();
        const newRole = this._roleSchema.build({
            // Only the installation names a hid: the default user role gets the one every instance shares.
            ...(data._hid ? { _hid: String(data._hid) } : {}),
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


    /**
     * Pairing tokens, keyed by the sha256 digest of the token so the map never holds a usable
     * token. In memory on purpose: a token lives 120 s, and a restart dropping pending codes is
     * harmless. Known constraint: with several processes on one database (Cloud Connect owner,
     * the self-update candidate container) a token minted on one process cannot be paired on
     * another — the user retries. The upgrade path is a digest with a TTL in Mongo, consumed with
     * an atomic findOneAndDelete.
     */
    private _pairingTokens = new Map<string, IPairingEntry>();
    /** The digest of each user's one live pairing token. */
    private _pairingTokenByUser = new Map<string, string>();

    private _purgeExpiredPairingTokens(now: number): void {
        for (const [digest, entry] of this._pairingTokens) {
            if (entry.expiresAt <= now) {
                this._dropPairingEntry(digest, entry);
            }
        }
    }

    private _dropPairingEntry(digest: string, entry: IPairingEntry): void {
        this._pairingTokens.delete(digest);
        if (this._pairingTokenByUser.get(entry.userId) === digest) {
            this._pairingTokenByUser.delete(entry.userId);
        }
    }

    /**
     * Mints a one-time pairing token for a user: 256 random bits, valid for 120 s. Each user has
     * one live token — minting again invalidates the previous one, consumed or not.
     */
    public createPairingToken(userId: string, tenant?: string): { token: string; expiresIn: number } {
        const now = Date.now();
        this._purgeExpiredPairingTokens(now);

        const previous = this._pairingTokenByUser.get(userId);
        if (previous) {
            this._pairingTokens.delete(previous);
        }

        const token = crypto.randomBytes(32).toString('base64url');
        const digest = sha256(token);
        this._pairingTokens.set(digest, { userId, tenant, expiresAt: now + PAIRING_TOKEN_TTL_SECONDS * 1000 });
        this._pairingTokenByUser.set(userId, digest);

        return { token, expiresIn: PAIRING_TOKEN_TTL_SECONDS };
    }

    /**
     * Consumes a pairing token. Synchronous on purpose: the check and the mark happen in one
     * turn of the event loop, so of two concurrent pairs with one token exactly one wins. The
     * consumed entry stays at least PAIRING_STATUS_GRACE_SECONDS past the pairing, so the browser's
     * status poll can show the device even when the pairing happened in the code's last seconds.
     * The consumed flag, not the lifetime, keeps the token from being used again.
     */
    public consumePairingToken(token: string, deviceName: string): { userId: string; tenant?: string } | { reason: PairingRefusal } {
        const now = Date.now();
        const entry = this._pairingTokens.get(sha256(token));
        if (!entry || entry.expiresAt <= now) {
            return { reason: "invalid" };
        }
        if (entry.consumed) {
            return { reason: "used" };
        }
        entry.consumed = { deviceName };
        entry.expiresAt = Math.max(entry.expiresAt, now + PAIRING_STATUS_GRACE_SECONDS * 1000);
        return { userId: entry.userId, tenant: entry.tenant };
    }

    /**
     * Forgets a consumed pairing token whose pairing then failed, so the browser does not report
     * a device as connected that never got a session. The token stays unusable.
     */
    public releasePairingToken(token: string): void {
        const digest = sha256(token);
        const entry = this._pairingTokens.get(digest);
        if (entry) {
            this._dropPairingEntry(digest, entry);
        }
    }

    /** The state of the user's live pairing token. */
    public getPairingStatus(userId: string): IPairingStatus {
        this._purgeExpiredPairingTokens(Date.now());
        const digest = this._pairingTokenByUser.get(userId);
        const entry = digest ? this._pairingTokens.get(digest) : undefined;
        if (!entry) {
            return { status: "none" };
        }
        return entry.consumed
            ? { status: "consumed", deviceName: entry.consumed.deviceName }
            : { status: "pending" };
    }

    /**
     * Drops the user's live pairing token. A pending one can no longer be paired; a consumed one
     * only loses its status — the device session it created stays (revoke it under Devices).
     */
    public cancelPairingToken(userId: string): void {
        const digest = this._pairingTokenByUser.get(userId);
        const entry = digest ? this._pairingTokens.get(digest) : undefined;
        if (digest && entry) {
            this._dropPairingEntry(digest, entry);
        } else if (digest) {
            this._pairingTokenByUser.delete(userId);
        }
    }

    /**
     * Logs a user in on a device: signs an access token and a refresh token and whitelists the
     * refresh token's digest as a `userDevicesLoggedIn` row. A paired phone (`source: "pair"`)
     * gets `app.mobile.sessionDays` instead of `jwtRefreshExpiration`, and both tokens carry
     * the claim `src` so the session can tell it came from pairing.
     */
    public async loginAccessToken(data: {deviceName?: string, user: User, remember?: boolean, source?: SessionSource}): Promise<{accessToken: string, refreshToken: string, refreshExpiresAt: Date}> {
        const {user, remember, source} = data;

        const deviceName = data.deviceName ? data.deviceName : "Unknown Device";
        const refreshExpiry = source === "pair"
            ? Configs.getMobileSessionDays() * 24 * 60 * 60
            : !!remember
                ? Configs.getServerConfigs().jwtRefreshExpiration
                : 8 * 60 * 60; // limit a session to 8 hours
        const sourceClaim = source ? {src: source} : {};

        const refreshToken = jwt.sign({id: user.id.toString(), jti: crypto.randomUUID(), ...sourceClaim}, Configs.getServerConfigs().jwtSecret, {expiresIn: refreshExpiry});
        const accessToken = jwt.sign({id: user.id.toString(), access: true, ...sourceClaim}, Configs.getServerConfigs().jwtSecret, {expiresIn: Configs.getServerConfigs().jwtAccessExpiration});

        const refreshTokenDigest = sha256(refreshToken);
        const refreshExpiresAt = addSeconds(new Date(), refreshExpiry);
        const device = this._userDevicesSchema.build({
            device: deviceName,
            refreshToken: refreshTokenDigest,
            expires: refreshExpiresAt,
            createdBy: user.values, 
            updatedBy: user.values, 
            createdAt: new Date(), 
            updatedAt: new Date(), 
        });

        // Create a new entry
        await ContentService.getInstance().create(device);
        
        // Remove all expired logins and deleted ones
        await MongoAdapter.getInstance().deleteDocumentHard(collectionOf(this._userDevicesSchema), FilterService.getInstance().getFilterSchema(this._userDevicesSchema).build({fields: {deleted: {$eq: true}}} ));
        
        return {accessToken, refreshToken, refreshExpiresAt};
    }

    /**
     * Checks a refresh token on every path that spends one — refresh, logout and the embedded
     * token: the signature must hold and the token must be a refresh token (a `jti`, no `access`,
     * no `sid` and no `act`), its user must exist and not be deleted, and its digest must still be
     * whitelisted as a device of that user. A device logged out under Devices or a deleted user
     * therefore fails here, however long the token itself would still be valid.
     *
     * @returns undefined when the token does not qualify
     * @throws when the check itself fails (database unreachable), so no session is ended on it
     */
    public async verifyRefreshToken(refreshToken: string): Promise<IVerifiedRefreshToken | undefined> {
        let claims: string | { id?: unknown; jti?: unknown; access?: unknown; sid?: unknown; act?: unknown; src?: unknown };
        try {
            claims = jwt.verify(refreshToken, Configs.getServerConfigs().jwtSecret) as typeof claims;
        } catch (e) {
            return undefined;
        }
        if (
            typeof claims === "string"
            || typeof claims.id !== "string"
            || typeof claims.jti !== "string"
            || claims.access !== undefined
            || claims.sid !== undefined
            || claims.act !== undefined
        ) {
            return undefined;
        }

        let user: User;
        try {
            user = await this.getUserById(claims.id);
        } catch (e) {
            // Only a user that is gone refuses the token. Anything else (database down, a
            // timeout) is no verdict on the token: it propagates, so the caller answers 503 and a
            // client keeps its session instead of being signed out by a blip.
            if (e instanceof NotFoundError) {
                return undefined;
            }
            throw e;
        }
        // findDocumentById applies no deleted filter — the same gate getApiKeyData has.
        if (user.values.deleted === true) {
            return undefined;
        }

        // check refreshToken against whitelist
        const refreshTokenDigest = sha256(refreshToken);
        const userFilter = FilterService.getInstance().getFilterSchema(this._userDevicesSchema).build({fields: {createdBy: {$eq: user._hid.toString()}}});
        const availableToken = await MongoAdapter
            .getInstance()
            .findDocuments(
                collectionOf(this._userDevicesSchema),
                this._userDevicesSchema,
                {
                    filter: userFilter,
                });

        for (const token of availableToken ?? []) {
            if (token?.refreshToken && _.isString(token.refreshToken) && Bcrypt.compareSync(refreshTokenDigest, token.refreshToken)) {
                return {
                    user,
                    deviceHid: String(token._hid),
                    src: claims.src === "pair" ? "pair" : undefined,
                };
            }
        }
        return undefined;
    }

    /**
     * A new access token for a refresh token that still holds (see verifyRefreshToken). The
     * access token carries the session's `src` on, so a paired phone stays recognizable.
     */
    public async refreshAccessToken(refreshToken: string): Promise<{accessToken: string, refreshToken: string, user: User} | undefined> {
        // remove expired tokens — best effort: housekeeping must not fail the refresh itself
        try {
            await MongoAdapter.getInstance().deleteDocumentHard(collectionOf(this._userDevicesSchema), FilterService.getInstance().getFilterSchema(this._userDevicesSchema).build({fields: {expires: {$lt: new Date()}}} ));
        } catch {
            // the next refresh tries again
        }

        const verified = await this.verifyRefreshToken(refreshToken);
        if (!verified) {
            return undefined;
        }

        const {user, src} = verified;
        const accessToken = jwt.sign({id: user.id.toString(), access: true, ...src ? {src} : {}}, Configs.getServerConfigs().jwtSecret, {expiresIn: Configs.getServerConfigs().jwtAccessExpiration});
        return {accessToken, refreshToken, user};
    }

    /**
     * Checks a token the way every authenticated entry point does — the REST authenticators
     * (plugins/jwt.ts) and the websocket namespaces (NamespaceSocket): the signature must hold, the
     * token must not have expired, and it must be an access token. The refresh token is signed
     * without `access`; it only buys a new access token at /api/users/refresh and authenticates
     * nothing on its own; neither does a delegated user token (`act`). Throws when the token does
     * not qualify; the caller loads the user the claims name (getUserById), so a failed load stays
     * apart from a refused token.
     */
    public verifyAccessToken(token: string): IAccessTokenClaims {
        const claims = jwt.verify(token, Configs.getServerConfigs().jwtSecret) as string | { id?: unknown; access?: unknown; sid?: unknown; act?: unknown; src?: unknown };
        // `act` marks a delegated user token (apps/delegation/userDelegation): it counts only
        // together with its app's signature, never as an access token on its own.
        if (typeof claims === "string" || claims.access !== true || claims.act !== undefined || typeof claims.id !== "string") {
            throw new Error("unauthorized");
        }
        return {
            id: claims.id,
            sid: typeof claims.sid === "string" ? claims.sid : undefined,
            src: claims.src === "pair" ? "pair" : undefined,
        };
    }

    /**
     * Ends the device session of a refresh token: its whitelisted `userDevicesLoggedIn` row is
     * removed, so the token buys no further access token.
     *
     * @returns whether the token still held and its device was removed
     */
    public async logoutRefreshToken(refreshToken: string): Promise<boolean> {
        const verified = await this.verifyRefreshToken(refreshToken);
        if (!verified) {
            return false;
        }

        await MongoAdapter
            .getInstance()
            .deleteDocumentHardById(collectionOf(this._userDevicesSchema), verified.deviceHid);
        return true;
    }


    public async getApiKeyData(data: {keyId: string}): Promise<{secret: string, name: string, _hid: string, user: User}> {
        const {keyId} = data;


        // get api key entry by keyId
        const apiKey = await MongoAdapter
            .getInstance()
            .findDocumentById(
                collectionOf(this._userApiKeysSchema), 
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

        // The secret lives in the secret store; a key written while the store had no keyring
        // still holds it in its record (apiKeySecrets).
        const secret = await apiKeySecretOf(apiKey);
        if (!secret) {
            throw Error("Unauthenticated");
        }

        return {
            ...apiKey as {name: string, _hid: string},
            secret,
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
                .findDocumentById(collectionOf(this._userApiKeysSchema), keyId);
        } catch {
            return undefined;
        }
        if (!apiKey || apiKey.deleted === true) {
            return undefined;
        }
        // Stored, the owner reference is the user's ObjectId; only a populated one names its hid.
        const owner = String(apiKey.createdBy ?? "");
        const ownerHid = hidOf(apiKey.createdBy) || (isHidHex(owner) ? toHid(this._userSchema.name, owner) : "");
        return { ownerHid, cloudAccess: apiKey.cloudAccess === true };
    }
}

// Singleton export
export default UserService;
