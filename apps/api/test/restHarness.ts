import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import type { IValues } from "../src/system/fields/BaseCollection.js";
import type { IRole } from "../src/system/user/Role.js";
import Crypto from "crypto";
import Fastify from "fastify";
import _ from "lodash";
import { APP_USER_TOKEN_HEADER } from "herp-types/utils";
import { errorHandling } from "../src/api/rest/general/errorHandling.js";
import { registerPlugins } from "../src/api/rest/plugins/index.js";
import { registerRoutes } from "../src/api/rest/routes/index.js";
import ContentService from "../src/system/content/ContentService.js";
import UserService from "../src/system/user/UserService.js";
import HerpId from "../src/system/utils/idProvider/IdProvider.js";
import { getHid } from "../src/system/utils/helper.js";
import { contentTypeOf, hidType, toHid } from "herp-types";

/**
 * @file The real REST stack for e2e specs, and the accounts that call it.
 *
 * A spec about what a caller may do over REST needs the same arrangement every time: the server
 * composed like RestService composes it, an installation made by the real POST /api/install, users
 * on its roles, and api keys whose requests are signed the way herp-connect signs them. That
 * arrangement lives here once, so the specs stay about behaviour and cannot drift in what "an
 * installation" or "a signed request" means. An app acting as a user signs the user token it
 * forwards as well, the way herp-connect's `asUser` view does (signedInjectAsUser).
 *
 * Specs reach the server through `inject`, which binds no port.
 */

/** The system bundle: users, roles, tenants, api keys and device sessions. */
export const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
/** The Host header every signed request carries and signs, as herp-connect does. */
export const HOST = "herp.test";

export type Method = "GET" | "POST" | "PUT" | "DELETE";

/** One entry of a role's `permissions`. */
export type RolePermission = IRole["permissions"][number];

/** The administrator grant, as the installation's Admin role holds it. */
export const ADMIN_GRANT: RolePermission = { label: "Admin", type: "allow", schema: "Special", fields: ["admin"], actions: ["all"] };

export interface IApiKeyPair {
    keyId: string;
    secret: string;
}

/** A persisted user, its stored roles (its own role first) and an api key that authenticates as it. */
export interface IAccount {
    hid: string;
    roles: Array<string>;
    key: IApiKeyPair;
}

/** What POST /api/install creates: the first user (here with an api key), the "Admin" and the default "User" role. */
export interface IInstallation {
    admin: IAccount;
    adminRoleHid: string;
    userRoleHid: string;
}

export interface IRestAppOptions {
    /**
     * Routes or hooks a spec adds behind the real ones, before the server is sealed by `ready`:
     * a route that answers slowly or largely, a hook that records what reached a route.
     */
    extraRoutes?: (fastify: FastifyInstance) => void;
}

/** The server as RestService.start composes it, without listen and swagger. */
export async function buildRestApp(options: IRestAppOptions = {}): Promise<FastifyInstance> {
    const fastify = Fastify({ logger: false, bodyLimit: 16 * 1024 * 1024 });
    errorHandling(fastify);
    await registerPlugins(fastify);
    registerRoutes(fastify);
    options.extraRoutes?.(fastify);
    await fastify.ready();
    return fastify;
}

/** The base64 HMAC-SHA256 of a signing string, as herp-connect and fastify-api-key compute it. */
export function hmacOf(secret: string, signingString: string): string {
    return Crypto.createHmac("sha256", secret).update(signingString).digest("base64");
}

/**
 * A request signed with an api key the way herp-connect signs it: an HMAC over the request target
 * and the Host header. Further headers, such as x-tenant, travel unsigned, as they do there.
 */
export function signedInject(
    app: FastifyInstance,
    key: IApiKeyPair,
    method: Method,
    url: string,
    payload?: Record<string, unknown>,
    headers: Record<string, string> = {},
): Promise<LightMyRequestResponse> {
    const signingString = `(request-target): ${method.toLowerCase()} ${url}\nhost: ${HOST}`;
    const signature = hmacOf(key.secret, signingString);
    return app.inject({
        method,
        url,
        payload,
        headers: {
            ...headers,
            host: HOST,
            authorization: `Signature keyId="${key.keyId}",algorithm="hmac-sha256",headers="(request-target) host",signature="${signature}"`,
        },
    });
}

/**
 * A request of an app acting as a user, the way herp-connect's `asUser` view sends it: the user
 * token as x-herp-user-token, signed as the third line after the request target and the Host
 * header. `signToken: false` signs only the request target and the Host header but still sends
 * the token, as a replayed static signature would.
 */
export function signedInjectAsUser(
    app: FastifyInstance,
    key: IApiKeyPair,
    method: Method,
    url: string,
    userToken: string,
    payload?: Record<string, unknown>,
    options: { signToken?: boolean } = {},
): Promise<LightMyRequestResponse> {
    const signToken = options.signToken ?? true;
    const signingString = `(request-target): ${method.toLowerCase()} ${url}\nhost: ${HOST}`
        + (signToken ? `\n${APP_USER_TOKEN_HEADER}: ${userToken}` : "");
    const signedHeaders = signToken ? `(request-target) host ${APP_USER_TOKEN_HEADER}` : "(request-target) host";
    return app.inject({
        method,
        url,
        payload,
        headers: {
            host: HOST,
            [APP_USER_TOKEN_HEADER]: userToken,
            authorization: `Signature keyId="${key.keyId}",algorithm="hmac-sha256",headers="${signedHeaders}",signature="${hmacOf(key.secret, signingString)}"`,
        },
    });
}

/**
 * An api key minted the way an app install mints one (performInstall): a userApiKeys record with a
 * secret and its owner as createdBy, persisted through ContentService. A given secret is stored as
 * is; the content API instead generates one and reveals it once.
 */
export async function createApiKey(ownerHid: string, label: string, secret: string = Crypto.randomBytes(18).toString("base64url")): Promise<IApiKeyPair> {
    const schema = ContentService.getInstance().getContentSchemaByName(SYSTEM_BUNDLE, "userApiKeys");
    const now = new Date();
    const key = await ContentService.getInstance().create(schema.build({
        label,
        secret,
        createdBy: ownerHid,
        updatedBy: ownerHid,
        createdAt: now,
        updatedAt: now,
    }));
    return {
        keyId: key._hid.toHexString(),
        secret: String(key.values.secret),
    };
}

/** The hid of the userApiKeys record behind a key: the key id is its hex part. */
export function apiKeyHid(key: IApiKeyPair): string {
    return toHid(contentTypeOf("system", "userApiKeys"), key.keyId);
}

/** A user added through UserService, as an administrator adds one, plus an api key of its own. */
export async function createAccount(name: string, roles: Array<string>, creatorHid: string): Promise<IAccount> {
    const hid = new HerpId("Content__system__users").toString();
    const user = await UserService.getInstance().createUser({
        _hid: hid,
        username: name,
        realName: name,
        email: `${name}@example.test`,
        password: Crypto.randomBytes(18).toString("base64url"),
        language: "en",
        roles,
        userType: ["human"],
    }, { creatorUserId: creatorHid });
    return {
        hid,
        roles: (user.values.roles as Array<unknown>).map((role) => String(role)),
        key: await createApiKey(hid, name),
    };
}

/** The hid of a stored reference, whether it is kept as a string or as a populated value. */
export function hidOf(value: unknown): string {
    return typeof value === "string" ? value : (getHid(value) || String(value));
}

/** A system record as stored, read past every permission. */
export async function storedValues(entity: string, hid: string): Promise<IValues> {
    const content = await ContentService.getInstance().getByNameAndId({ bundle: "system", entity, id: hid });
    return content.cloneValues();
}

/** Every record of a system entity as stored, read past every permission. */
export async function storedList(entity: string): Promise<Array<IValues>> {
    const list = await ContentService.getInstance().get("system", entity, { limit: 1000 });
    return list.data.map((content) => content.cloneValues());
}

/**
 * The real installation through POST /api/install: the default tenant, the "Admin" and the default
 * "User" role, and the first user holding both, who also gets an api key. The roles are the
 * installed system roles of those titles.
 */
export async function installViaRest(app: FastifyInstance): Promise<IInstallation> {
    const install = await app.inject({
        method: "POST",
        url: "/api/install",
        payload: { username: "admin", realName: "Admin", email: "admin@example.test", password: Crypto.randomBytes(18).toString("base64url"), language: "en" },
    });
    expect(install.statusCode).toBe(200);
    const adminValues = install.json<IValues>();
    const adminHid = hidOf(adminValues._hid);

    const roles = await storedList("roles");
    const installedRole = (title: string): string => hidOf(roles.find((role) => role.title === title && role.type === "system")?._hid);
    const installation: IInstallation = {
        admin: {
            hid: adminHid,
            roles: (adminValues.roles as Array<unknown>).map(hidOf),
            key: await createApiKey(adminHid, "admin"),
        },
        adminRoleHid: installedRole("Admin"),
        userRoleHid: installedRole("User"),
    };
    expect(hidType(installation.adminRoleHid)).toBe(contentTypeOf("system", "roles"));
    expect(hidType(installation.userRoleHid)).toBe(contentTypeOf("system", "roles"));
    expect(installation.admin.roles).toEqual(expect.arrayContaining([installation.adminRoleHid, installation.userRoleHid]));
    return installation;
}

/**
 * Gives the enclosing describe a same-realm structuredClone. Call it before the describe's own
 * hooks, so the swap precedes its setup.
 *
 * Under jest's VM-module realms the host structuredClone returns Dates of another realm, which
 * Joi's date check rejects. BaseCollection.cloneValues feeds such a clone back into a build where
 * ContentResolver.createContent hands a new user to UserService.createUser, so
 * POST /api/content/system/users would fail for every caller, unlike in production. A same-realm
 * deep clone keeps that path running as it does in production.
 */
export function useSameRealmStructuredClone(): void {
    const hostStructuredClone = globalThis.structuredClone;

    beforeAll(() => {
        globalThis.structuredClone = (<T>(value: T): T => _.cloneDeep(value)) as typeof structuredClone;
    });

    afterAll(() => {
        globalThis.structuredClone = hostStructuredClone;
    });
}
