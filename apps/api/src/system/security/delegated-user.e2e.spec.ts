import type { FastifyInstance, FastifyRequest, LightMyRequestResponse } from "fastify";
import type { IValues } from "../fields/BaseCollection.js";
import type { IAccount, IApiKeyPair, Method } from "../../../test/restHarness.js";
import type { IVocabularySummary } from "../../resolvers/VocabularyResolver.js";
import { jest } from "@jest/globals";
import Crypto from "crypto";
import jwt from "jsonwebtoken";
import { APP_USER_TOKEN_HEADER } from "herp-types/utils";
import TestSetup from "../../../test/TestSetup.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import {
    HOST,
    buildRestApp,
    createAccount,
    createApiKey,
    hidOf,
    hmacOf,
    installViaRest,
    signedInject,
    signedInjectAsUser,
    useSameRealmStructuredClone,
} from "../../../test/restHarness.js";
import * as Configs from "../../serverconfig/index.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import CoreUpdateResolver from "../../resolvers/CoreUpdateResolver.js";
import AppService from "../apps/AppService.js";
import { mintUserToken, signDelegatedToken } from "../apps/delegation/userDelegation.js";
import { appUserEmail } from "../apps/model/appUser.js";
import ContentService from "../content/ContentService.js";
import UserService from "../user/UserService.js";
import vocabularySystemConfiguration from "../vocabularies/VocabularySystemConfigurations.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import { getHid } from "../utils/helper.js";

/**
 * @file An app acting as a user over the real REST stack: a request signed by an app's key that
 * carries a user token (x-herp-user-token, covered by the signature) becomes a request of that user
 * — on the main and the media chain — and every way around it is refused with its own reason: the
 * token alone, next to a bearer token or the media cookie, outside the signature (also through the
 * parser bypasses of a repeated or a hidden headers parameter), expired, minted for another app,
 * held by an app without the grant or by a person's key, or naming a user that is gone. Delegated,
 * the user's data rights hold (records name the user), while the session credentials and every
 * administrative route stay refused, an administrator's included.
 */

const WHOAMI = "/api/probe/whoami";
// A static route beats the parametric /api/assets/:id/blob in find-my-way, so this probe sits on
// the media chain (auth.ts) without an asset behind it.
const MEDIA = "/api/assets/probe/blob";
const NOTES = "/api/content/crm/notes";

const bundle = ConfigurationGenerator.bundles.bundle({ name: "crm" });
/** A plain content type: its records name their creator (`createdBy`). */
const notes = ConfigurationGenerator.entities.entity({
    numberOfFields: 0,
    name: "notes",
    bundle: bundle._hid.toString(),
    fields: [
        { ...ConfigurationGenerator.fields.fieldString(), name: "title" },
    ],
});

/** Installed and granted: the operator consented to its actAsUser. */
const delegatingApp = { ...ConfigurationGenerator.apps.app(), name: "delegating", installed: true, actAsUser: true };
/** Installed, without the grant. */
const plainApp = { ...ConfigurationGenerator.apps.app(), name: "plain", installed: true };

interface IProbeAnswer {
    user: string;
    credential: unknown;
}

describe("An app acting as a user (delegated user token)", () => {

    const test = new TestSetup();
    let app: FastifyInstance;

    let admin: IAccount;
    let alice: IAccount;
    let delegating: { hid: string; key: IApiKeyPair };
    let plain: { hid: string; key: IApiKeyPair };

    /** The service user an install creates for an app (performInstall), plus its api key. */
    async function serviceUser(name: string, creatorHid: string): Promise<IApiKeyPair> {
        const hid = new HerpId("Content__system__users").toString();
        await UserService.getInstance().createUser({
            _hid: hid,
            username: name,
            realName: name,
            email: appUserEmail(name),
            password: Crypto.randomBytes(18).toString("base64url"),
            language: "en",
            roles: [],
            userType: ["app"],
        }, { creatorUserId: creatorHid });
        return createApiKey(hid, name);
    }

    /** A token of `userHid` for the app record `appHid`, as the proxy mints it. */
    async function tokenOf(userHid: string, appHid: string = delegating.hid): Promise<string> {
        const user = await UserService.getInstance().getUserById(userHid);
        const token = mintUserToken({ user, app: appHid, ttlSeconds: 120 });
        expect(token).toEqual(expect.any(String));
        return token as string;
    }

    /** An access token of the kind a login hands out. */
    function accessTokenOf(userHid: string): string {
        return jwt.sign({ id: userHid, access: true }, Configs.getServerConfigs().jwtSecret, { expiresIn: 60 });
    }

    const expiryOf = (token: string): number => (jwt.decode(token) as { exp: number }).exp;

    function refused(response: LightMyRequestResponse, status: number, reason: string): void {
        expect([response.statusCode, response.json()]).toEqual([status, { reason }]);
    }

    /** The two parser bypasses: the library verifies the two-line signature, a naive reader sees the token listed. */
    function bypassAuthorizations(key: IApiKeyPair, method: Method, url: string): Array<string> {
        const signature = hmacOf(key.secret, `(request-target): ${method.toLowerCase()} ${url}\nhost: ${HOST}`);
        return [
            `Signature keyId="${key.keyId}",algorithm="hmac-sha256",headers="(request-target) host ${APP_USER_TOKEN_HEADER}",headers="(request-target) host",signature="${signature}"`,
            `Signature x headers="(request-target) host ${APP_USER_TOKEN_HEADER}",keyId="${key.keyId}",algorithm="hmac-sha256",headers="(request-target) host",signature="${signature}"`,
        ];
    }

    useSameRealmStructuredClone();
    // The vocabularies entity is not part of the TestSetup default boot; registering it before
    // beforeAll folds it into the same init.
    vocabularySystemConfiguration();

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration(notes);
        test.addConfiguration(delegatingApp);
        test.addConfiguration(plainApp);
        await test.enableMongoAdapter();
        await test.beforeAll();
        await AppService.getInstance().init();
        ContentResolver.getInstance();
        CoreUpdateResolver.getInstance();
        app = await buildRestApp({
            extraRoutes: (fastify) => {
                const whoami = async (request: FastifyRequest): Promise<IProbeAnswer> => ({ user: String(request.User._hid), credential: request.credential });
                fastify.get(WHOAMI, whoami);
                fastify.get(MEDIA, whoami);
            },
        });
    });

    beforeEach(async () => {
        let userRoleHid: string;
        ({ admin, userRoleHid } = await installViaRest(app));
        alice = await createAccount("alice", [userRoleHid], admin.hid);
        delegating = { hid: delegatingApp._hid.toString(), key: await serviceUser(delegatingApp.name, admin.hid) };
        plain = { hid: plainApp._hid.toString(), key: await serviceUser(plainApp.name, admin.hid) };
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await test.afterEach();
    });

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });

    it("uses the fixtures the gate reads: two installed app records, one granted", () => {
        const records = AppService.getInstance().allApps;
        expect(records.find((record) => record._hid.toString() === delegating.hid)?.values).toMatchObject({ installed: true, actAsUser: true });
        expect(records.find((record) => record._hid.toString() === plain.hid)?.values.actAsUser).not.toBe(true);
    });

    describe("authentication", () => {

        it("turns a signature that covers the token into a request of the token's user, on both chains", async () => {
            const token = await tokenOf(alice.hid);

            for (const url of [WHOAMI, MEDIA]) {
                const response = await signedInjectAsUser(app, delegating.key, "GET", url, token);
                expect([url, response.statusCode]).toEqual([url, 200]);
                expect(response.json<IProbeAnswer>()).toEqual({
                    user: alice.hid,
                    credential: { kind: "delegated", app: delegating.hid, expiresAt: expiryOf(token) },
                });
            }
        });

        it("leaves a signature without a token the app's own request", async () => {
            for (const url of [WHOAMI, MEDIA]) {
                const response = await signedInject(app, delegating.key, "GET", url);
                expect(response.statusCode).toBe(200);
                expect(response.json<IProbeAnswer>().user).not.toBe(alice.hid);
                expect(response.json<IProbeAnswer>().credential).toEqual({ kind: "apiKey" });
            }
        });

        it("refuses the token alone", async () => {
            const token = await tokenOf(alice.hid);

            const response = await app.inject({ method: "GET", url: WHOAMI, headers: { host: HOST, [APP_USER_TOKEN_HEADER]: token } });

            refused(response, 401, "jwt must be provided");
        });

        it("refuses the token next to a bearer token or the media cookie", async () => {
            const token = await tokenOf(alice.hid);
            const access = accessTokenOf(alice.hid);

            refused(await app.inject({ method: "GET", url: WHOAMI, headers: { authorization: `Bearer ${access}`, [APP_USER_TOKEN_HEADER]: token } }), 401, "delegated-token-needs-signature");
            refused(await app.inject({ method: "GET", url: MEDIA, headers: { [APP_USER_TOKEN_HEADER]: token }, cookies: { "x-accessToken": access } }), 401, "delegated-token-needs-signature");
        });

        it("refuses a token the signature did not cover, also through a repeated or a hidden headers parameter", async () => {
            const token = await tokenOf(alice.hid);

            refused(await signedInjectAsUser(app, delegating.key, "GET", WHOAMI, token, undefined, { signToken: false }), 401, "delegated-unsigned");
            for (const authorization of bypassAuthorizations(delegating.key, "GET", WHOAMI)) {
                const response = await app.inject({ method: "GET", url: WHOAMI, headers: { host: HOST, authorization, [APP_USER_TOKEN_HEADER]: token } });
                // The reason shows the signature itself held (an HMAC failure answers jwt must be provided).
                refused(response, 401, "delegated-unsigned");
            }
        });

        it("refuses a repeated token header", async () => {
            const token = await tokenOf(alice.hid);
            const tokens = [token, token];
            // inject joins the values into one string, as Node does; the HMAC covers that string.
            const signature = hmacOf(delegating.key.secret, `(request-target): get ${WHOAMI}\nhost: ${HOST}\n${APP_USER_TOKEN_HEADER}: ${tokens.join(",")}`);

            const response = await app.inject({
                method: "GET",
                url: WHOAMI,
                headers: {
                    host: HOST,
                    [APP_USER_TOKEN_HEADER]: tokens,
                    authorization: `Signature keyId="${delegating.key.keyId}",algorithm="hmac-sha256",headers="(request-target) host ${APP_USER_TOKEN_HEADER}",signature="${signature}"`,
                },
            });

            refused(response, 401, "delegated-invalid");
        });

        it("refuses an expired token", async () => {
            const now = Math.floor(Date.now() / 1000);
            const expired = signDelegatedToken({ userHid: alice.hid, appHid: delegating.hid, issuedAt: now - 180, expiresAt: now - 60 });

            refused(await signedInjectAsUser(app, delegating.key, "GET", WHOAMI, expired), 401, "delegated-invalid");
        });

        it("refuses a token minted for another app record", async () => {
            const now = Math.floor(Date.now() / 1000);
            const forPlain = signDelegatedToken({ userHid: alice.hid, appHid: plain.hid, issuedAt: now, expiresAt: now + 60 });

            refused(await signedInjectAsUser(app, delegating.key, "GET", WHOAMI, forPlain), 403, "delegated-other-app");
        });

        it("refuses an app without the grant, even with a token for its own record", async () => {
            const now = Math.floor(Date.now() / 1000);
            const forPlain = signDelegatedToken({ userHid: alice.hid, appHid: plain.hid, issuedAt: now, expiresAt: now + 60 });

            expect(mintUserToken({ user: await UserService.getInstance().getUserById(alice.hid), app: plain.hid, ttlSeconds: 120 })).toBeUndefined();
            refused(await signedInjectAsUser(app, plain.key, "GET", WHOAMI, forPlain), 403, "delegated-not-granted");
        });

        it("refuses a person's own key", async () => {
            const token = await tokenOf(alice.hid);

            refused(await signedInjectAsUser(app, admin.key, "GET", WHOAMI, token), 403, "delegated-not-an-app");
        });

        it("refuses a token whose user was deleted", async () => {
            const token = await tokenOf(alice.hid);
            expect((await signedInject(app, admin.key, "DELETE", `/api/content/system/users/${alice.hid}`)).statusCode).toBe(200);

            refused(await signedInjectAsUser(app, delegating.key, "GET", WHOAMI, token), 401, "delegated-user-gone");
        });

        it("refuses a token naming an app's service user", async () => {
            const delegatingUser = (await UserService.getInstance().getUserByEmail(appUserEmail(delegatingApp.name)))._hid.toString();
            const now = Math.floor(Date.now() / 1000);
            const forService = signDelegatedToken({ userHid: delegatingUser, appHid: delegating.hid, issuedAt: now, expiresAt: now + 60 });

            refused(await signedInjectAsUser(app, delegating.key, "GET", WHOAMI, forService), 403, "delegated-not-a-person");
        });
    });

    describe("what a delegated request may do", () => {

        it("never reaches the session credentials", async () => {
            const token = await tokenOf(alice.hid);

            const pairing = await signedInjectAsUser(app, delegating.key, "POST", "/api/users/pairing-token", token, { password: "whatever" });
            const mediaCookie = await signedInjectAsUser(app, delegating.key, "POST", "/api/users/media-cookie", token);

            expect(pairing.statusCode).toBe(403);
            expect(pairing.json()).toMatchObject({ reason: "credential" });
            expect(mediaCookie.statusCode).toBe(403);
            expect(mediaCookie.json()).toMatchObject({ reason: "credential" });
        });

        it("writes the user's data as the user", async () => {
            const token = await tokenOf(alice.hid);

            const created = await signedInjectAsUser(app, delegating.key, "POST", NOTES, token, { title: "Written through an app" });

            expect(created.statusCode).toBe(200);
            const stored = await ContentService.getInstance().getByNameAndId({ bundle: "crm", entity: "notes", id: getHid(created.json<IValues>()) });
            expect(hidOf(stored.values.createdBy)).toBe(alice.hid);
        });
    });

    describe("an administrator acting through an app", () => {

        it("keeps the data rights and the configuration reads", async () => {
            const token = await tokenOf(admin.hid);

            const created = await signedInjectAsUser(app, delegating.key, "POST", NOTES, token, { title: "Admin note", createdBy: alice.hid });
            const forms = await signedInjectAsUser(app, delegating.key, "GET", "/api/forms", token);

            expect(created.statusCode).toBe(200);
            const stored = await ContentService.getInstance().getByNameAndId({ bundle: "crm", entity: "notes", id: getHid(created.json<IValues>()) });
            expect(hidOf(stored.values.createdBy)).toBe(admin.hid);
            expect(forms.statusCode).toBe(200);
        });

        it("administers nothing", async () => {
            const token = await tokenOf(admin.hid);
            const vocabulary = await signedInject(app, admin.key, "POST", "/api/vocabularies", { name: "colours", label: "Colours" });
            expect(vocabulary.statusCode).toBe(200);
            const vocabularyHid = vocabulary.json<IVocabularySummary>().hid;
            expect(vocabularyHid).toMatch(/^Content__system__vocabularies\./);

            const attempts: Array<[Method, string, Record<string, unknown> | undefined]> = [
                ["GET", `/api/apps/install/${delegating.hid}`, undefined],
                ["POST", `/api/apps/install/${plain.hid}`, undefined],
                ["POST", "/api/workflows", { bundle: bundle._hid.toString(), name: "workflowNightly", label: "Nightly", nodes: [], edges: [] }],
                ["PUT", "/api/system/counters/invoices", { value: 5 }],
                ["POST", "/api/system/migrations/0001-anything/run", undefined],
                ["POST", "/api/cloud/claim", { code: "ABCD-EFGH", label: "herp live" }],
                ["POST", "/api/configuration/reload", undefined],
                ["POST", "/api/content/system/userApiKeys", { label: "an app's own key" }],
                ["PUT", `/api/content/system/users/${admin.hid}`, { password: "taken-over-through-an-app" }],
                ["PUT", `/api/content/system/vocabularies/${vocabularyHid}`, { label: "Curated through an app" }],
            ];

            for (const [method, url, payload] of attempts) {
                const response = await signedInjectAsUser(app, delegating.key, method, url, token, payload);
                expect([method, url, response.statusCode]).toEqual([method, url, 403]);
            }
            // The same administrator, on their own key, still curates: the refusal is the delegation's.
            const curated = await signedInject(app, admin.key, "PUT", `/api/content/system/vocabularies/${vocabularyHid}`, { label: "Curated by the administrator" });
            expect(curated.statusCode).toBe(200);
        });
    });
});
