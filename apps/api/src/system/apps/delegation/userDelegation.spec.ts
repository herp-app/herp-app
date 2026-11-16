import type App from "../model/App.js";
import type { IApp } from "../model/App.js";
import type { IUser } from "../../user/User.js";
import type User from "../../user/User.js";
import { jest } from "@jest/globals";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import TestSetup from "../../../../test/TestSetup.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import * as Configs from "../../../serverconfig/index.js";
import AppService from "../AppService.js";
import { appUserEmail } from "../model/appUser.js";
import UserService from "../../user/UserService.js";
import NotFoundError from "../../systemLogMessages/NotFoundError.js";
import {
    appOfServiceUser,
    delegatedUser,
    isGranted,
    mintUserToken,
    nodeUserTokenTtlSeconds,
    PROXY_USER_TOKEN_TTL_SECONDS,
    signDelegatedToken,
    verifyDelegatedToken,
} from "./userDelegation.js";

/**
 * @file Specs of delegated user tokens: sign and verify (no other token kind passes), minting only
 * for a person and an installed, granted app record (capped by `notAfter`), the record bound by hid
 * so two apps whose names share a safe name never share a grant, the node token's lifetime, and
 * every refusal of delegatedUser in the order it checks them.
 */

const SIGNED = ["(request-target)", "host", "x-herp-user-token"];
const NOW = 1_900_000_000;

/** An app record as AppService holds it, reduced to what delegation reads. */
function appRecord(hid: string, name: string, values: Partial<IApp> = {}): App {
    return { _hid: hid, name, values: { name, installed: true, ...values } } as unknown as App;
}

const GRANTED = appRecord("App.aa0000000000000000000001", "foo.bar", { actAsUser: true });
const UNGRANTED = appRecord("App.aa0000000000000000000002", "foo-bar");

describe("userDelegation", () => {

    const test = new TestSetup();
    let apps: Array<App>;

    beforeAll(async () => {
        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
        apps = [GRANTED, UNGRANTED];
        jest.spyOn(AppService.getInstance(), "allApps", "get").mockImplementation(() => apps);
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    const person = (values: Partial<IUser> = {}): User => test.createUser({ ...ContentGenerator.users.user(), ...values });
    const serviceUserOf = (app: App): User => person({ email: appUserEmail(app.name), userType: ["app"] });
    const secret = () => Configs.getServerConfigs().jwtSecret;
    const freezeClock = () => jest.spyOn(Date, "now").mockReturnValue(NOW * 1000);
    const claimsOf = (token: string) => jwt.decode(token) as { id: string; sid: string; act: boolean; iat: number; exp: number };

    describe("signDelegatedToken and verifyDelegatedToken", () => {

        it("round-trips the user, the app record and the expiry", () => {
            const now = Math.floor(Date.now() / 1000);
            const token = signDelegatedToken({ userHid: "Content__system__users.aa0000000000000000000010", appHid: GRANTED._hid.toString(), issuedAt: now, expiresAt: now + 60 });

            expect(verifyDelegatedToken(token)).toEqual({ id: "Content__system__users.aa0000000000000000000010", sid: GRANTED._hid.toString(), exp: now + 60 });
            expect(claimsOf(token)).toMatchObject({ act: true, iat: now });
            expect(claimsOf(token)).not.toHaveProperty("access");
        });

        it("refuses every other kind of token, a foreign secret and an expired token", () => {
            const id = "Content__system__users.aa0000000000000000000010";
            const sid = GRANTED._hid.toString();
            const now = Math.floor(Date.now() / 1000);
            const refused: Array<[string, string]> = [
                ["access token", jwt.sign({ id, access: true }, secret(), { expiresIn: 60 })],
                ["embedded token", jwt.sign({ id, access: true, embedded: true, sid: "shop" }, secret(), { expiresIn: 60 })],
                ["access and act", jwt.sign({ id, access: true, act: true, sid }, secret(), { expiresIn: 60 })],
                ["refresh token", jwt.sign({ id, jti: crypto.randomUUID() }, secret(), { expiresIn: 3600 })],
                ["refresh with act", jwt.sign({ id, jti: crypto.randomUUID(), act: true, sid }, secret(), { expiresIn: 3600 })],
                ["no act", jwt.sign({ id, sid }, secret(), { expiresIn: 60 })],
                ["empty sid", jwt.sign({ id, sid: "", act: true }, secret(), { expiresIn: 60 })],
                ["no sid", jwt.sign({ id, act: true }, secret(), { expiresIn: 60 })],
                ["no user", jwt.sign({ sid, act: true }, secret(), { expiresIn: 60 })],
                ["no expiry", jwt.sign({ id, sid, act: true }, secret())],
                ["foreign secret", jwt.sign({ id, sid, act: true }, "another-secret", { expiresIn: 60 })],
                ["expired", signDelegatedToken({ userHid: id, appHid: sid, issuedAt: now - 120, expiresAt: now - 60 })],
                ["no token", "not-a-token"],
            ];

            for (const [label, token] of refused) {
                let outcome = "accepted";
                try {
                    verifyDelegatedToken(token);
                } catch {
                    outcome = "refused";
                }
                expect([label, outcome]).toEqual([label, "refused"]);
            }
        });
    });

    describe("mintUserToken", () => {

        it("signs a token of the user for the granted record, living exactly ttl seconds", () => {
            freezeClock();
            const alice = person();

            const token = mintUserToken({ user: alice, app: GRANTED._hid.toString(), ttlSeconds: PROXY_USER_TOKEN_TTL_SECONDS });

            const claims = claimsOf(token as string);
            expect(claims).toMatchObject({ id: alice._hid.toString(), sid: GRANTED._hid.toString(), act: true, iat: NOW, exp: NOW + 120 });
            expect(claims.exp - claims.iat).toBe(PROXY_USER_TOKEN_TTL_SECONDS);
        });

        it("never outlives notAfter, and mints nothing once notAfter has passed", () => {
            freezeClock();
            const alice = person();
            const app = GRANTED._hid.toString();

            const capped = mintUserToken({ user: alice, app, ttlSeconds: 120, notAfter: NOW + 30 });
            const later = mintUserToken({ user: alice, app, ttlSeconds: 120, notAfter: NOW + 600 });

            expect(claimsOf(capped as string).exp).toBe(NOW + 30);
            expect(claimsOf(later as string).exp).toBe(NOW + 120);
            expect(mintUserToken({ user: alice, app, ttlSeconds: 120, notAfter: NOW })).toBeUndefined();
            expect(mintUserToken({ user: alice, app, ttlSeconds: 120, notAfter: NOW - 1 })).toBeUndefined();
        });

        it("mints nothing without a person or without an installed, granted record", () => {
            const alice = person();
            const notInstalled = appRecord("App.aa0000000000000000000003", "parked", { installed: false, actAsUser: true });
            apps = [GRANTED, UNGRANTED, notInstalled];
            const app = GRANTED._hid.toString();

            expect(mintUserToken({ user: undefined, app, ttlSeconds: 120 })).toBeUndefined();
            expect(mintUserToken({ user: person({ deleted: true }), app, ttlSeconds: 120 })).toBeUndefined();
            expect(mintUserToken({ user: serviceUserOf(GRANTED), app, ttlSeconds: 120 })).toBeUndefined();
            expect(mintUserToken({ user: alice, app: "App.aa00000000000000000000ff", ttlSeconds: 120 })).toBeUndefined();
            expect(mintUserToken({ user: alice, app: notInstalled._hid.toString(), ttlSeconds: 120 })).toBeUndefined();
            expect(mintUserToken({ user: alice, app: UNGRANTED._hid.toString(), ttlSeconds: 120 })).toBeUndefined();
            expect(mintUserToken({ user: alice, app, ttlSeconds: 120 })).toEqual(expect.any(String));
        });

        // A technical user (the api key holder of a shop server) is no app's service user: the
        // gateway runs its calls as that user, so it gets a token like a person.
        it("mints for a technical user like for a person", () => {
            expect(mintUserToken({ user: person({ userType: ["technical"] }), app: GRANTED._hid.toString(), ttlSeconds: 120 })).toEqual(expect.any(String));
        });

        it("reads the grant live: a record that loses it mints nothing from then on", () => {
            const alice = person();
            const revoked = appRecord(GRANTED._hid.toString(), GRANTED.name, { actAsUser: true });
            apps = [revoked];

            expect(mintUserToken({ user: alice, app: revoked._hid.toString(), ttlSeconds: 120 })).toEqual(expect.any(String));
            revoked.values.actAsUser = undefined;
            expect(isGranted(revoked)).toBe(false);
            expect(mintUserToken({ user: alice, app: revoked._hid.toString(), ttlSeconds: 120 })).toBeUndefined();
        });
    });

    describe("two installed apps whose names share a safe name (foo.bar granted, foo-bar not)", () => {

        it("mints nothing for foo-bar's record", () => {
            expect(mintUserToken({ user: person(), app: UNGRANTED._hid.toString(), ttlSeconds: 120 })).toBeUndefined();
        });

        it("refuses a token minted for foo.bar that foo-bar's key presents", async () => {
            const alice = person();
            const token = mintUserToken({ user: alice, app: GRANTED._hid.toString(), ttlSeconds: 120 }) as string;
            const lookup = jest.spyOn(UserService.getInstance(), "getUserById").mockResolvedValue(alice);

            const result = await delegatedUser({ appUser: serviceUserOf(UNGRANTED), token, signedHeaders: SIGNED });

            expect(result).toEqual({ refusal: "other-app", status: 403 });
            expect(lookup).not.toHaveBeenCalled();
        });
    });

    describe("appOfServiceUser", () => {

        it("finds the installed record whose service user signed", () => {
            expect(appOfServiceUser(serviceUserOf(GRANTED))).toBe(GRANTED);
            expect(appOfServiceUser(serviceUserOf(UNGRANTED))).toBe(UNGRANTED);
        });

        it("finds none for a person, even under an app's address", () => {
            expect(appOfServiceUser(person({ email: appUserEmail(GRANTED.name), userType: ["human"] }))).toBeUndefined();
            expect(appOfServiceUser(person({ email: appUserEmail(GRANTED.name) }))).toBeUndefined();
        });

        it("finds none when two installed records share the name", () => {
            apps = [GRANTED, appRecord("App.aa0000000000000000000004", GRANTED.name, { bundle: "Bundle.aa0000000000000000000005", actAsUser: true })];

            expect(appOfServiceUser(serviceUserOf(GRANTED))).toBeUndefined();
        });

        it("takes the installed record next to one that is only registered under the same name", () => {
            const registered = appRecord("App.aa0000000000000000000004", GRANTED.name, { installed: false });
            apps = [registered, GRANTED];

            expect(appOfServiceUser(serviceUserOf(GRANTED))).toBe(GRANTED);
        });
    });

    describe("nodeUserTokenTtlSeconds", () => {

        it("is the timeout plus a grace minute, at most an hour", () => {
            expect(nodeUserTokenTtlSeconds(5000)).toBe(65);
            expect(nodeUserTokenTtlSeconds(30_000)).toBe(90);
            expect(nodeUserTokenTtlSeconds(1500)).toBe(62);
            expect(nodeUserTokenTtlSeconds(10_000_000)).toBe(3600);
        });
    });

    describe("delegatedUser", () => {

        const tokenFor = (user: User, app: App = GRANTED): string =>
            mintUserToken({ user, app: app._hid.toString(), ttlSeconds: 120 }) as string;

        it("resolves to a separate acting-app view of the token's user", async () => {
            const alice = person();
            const token = tokenFor(alice);
            const lookup = jest.spyOn(UserService.getInstance(), "getUserById").mockResolvedValue(alice);

            const result = await delegatedUser({ appUser: serviceUserOf(GRANTED), token, signedHeaders: SIGNED });

            if ("refusal" in result) {
                throw new Error(`refused: ${result.refusal}`);
            }
            expect(lookup).toHaveBeenCalledWith(alice._hid.toString());
            expect(result.app).toBe(GRANTED._hid.toString());
            expect(result.expiresAt).toBe(claimsOf(token).exp);
            expect(result.user).not.toBe(alice);
            expect(result.user._hid.toString()).toBe(alice._hid.toString());
            expect(result.user.actingApp).toBe(GRANTED._hid.toString());
            expect(alice.actingApp).toBeUndefined();
        });

        it("refuses a token the signature did not cover (401 unsigned)", async () => {
            const alice = person();

            for (const signedHeaders of [[], ["date"], ["(request-target)", "host"]]) {
                const result = await delegatedUser({ appUser: serviceUserOf(GRANTED), token: tokenFor(alice), signedHeaders });
                expect(result).toEqual({ refusal: "unsigned", status: 401 });
            }
        });

        it("refuses a token that does not verify (401 invalid)", async () => {
            const alice = person();
            const now = Math.floor(Date.now() / 1000);
            const expired = signDelegatedToken({ userHid: alice._hid.toString(), appHid: GRANTED._hid.toString(), issuedAt: now - 120, expiresAt: now - 1 });
            const access = jwt.sign({ id: alice._hid.toString(), access: true }, secret(), { expiresIn: 60 });

            for (const token of [expired, access, "forged"]) {
                const result = await delegatedUser({ appUser: serviceUserOf(GRANTED), token, signedHeaders: SIGNED });
                expect(result).toEqual({ refusal: "invalid", status: 401 });
            }
        });

        it("refuses a signer that is not the service user of exactly one installed app (403 not-an-app)", async () => {
            const alice = person();
            const token = tokenFor(alice);
            const uninstalled = appRecord("App.aa0000000000000000000006", "gone", { installed: false, actAsUser: true });
            apps = [GRANTED, UNGRANTED, uninstalled];

            for (const appUser of [person(), person({ email: appUserEmail(GRANTED.name) }), serviceUserOf(uninstalled)]) {
                const result = await delegatedUser({ appUser, token, signedHeaders: SIGNED });
                expect(result).toEqual({ refusal: "not-an-app", status: 403 });
            }

            apps = [GRANTED, appRecord("App.aa0000000000000000000004", GRANTED.name, { actAsUser: true })];
            const shared = await delegatedUser({ appUser: serviceUserOf(GRANTED), token, signedHeaders: SIGNED });
            expect(shared).toEqual({ refusal: "not-an-app", status: 403 });
        });

        it("refuses a token minted for another record (403 other-app)", async () => {
            const alice = person();
            const other = appRecord("App.aa0000000000000000000007", "other", { actAsUser: true });
            apps = [GRANTED, UNGRANTED, other];

            const result = await delegatedUser({ appUser: serviceUserOf(GRANTED), token: tokenFor(alice, other), signedHeaders: SIGNED });

            expect(result).toEqual({ refusal: "other-app", status: 403 });
        });

        it("refuses a signer whose record does not hold the grant (403 not-granted)", async () => {
            const alice = person();
            const token = signDelegatedToken({ userHid: alice._hid.toString(), appHid: UNGRANTED._hid.toString(), issuedAt: Math.floor(Date.now() / 1000), expiresAt: Math.floor(Date.now() / 1000) + 60 });

            const result = await delegatedUser({ appUser: serviceUserOf(UNGRANTED), token, signedHeaders: SIGNED });

            expect(result).toEqual({ refusal: "not-granted", status: 403 });
        });

        it("refuses a user that is gone or deleted (401 user-gone) and rethrows any other failure", async () => {
            const alice = person();
            const token = tokenFor(alice);
            const lookup = jest.spyOn(UserService.getInstance(), "getUserById");

            lookup.mockRejectedValueOnce(new NotFoundError({ message: "no such user" }));
            expect(await delegatedUser({ appUser: serviceUserOf(GRANTED), token, signedHeaders: SIGNED })).toEqual({ refusal: "user-gone", status: 401 });

            lookup.mockResolvedValueOnce(person({ _hid: alice._hid.toString(), deleted: true }));
            expect(await delegatedUser({ appUser: serviceUserOf(GRANTED), token, signedHeaders: SIGNED })).toEqual({ refusal: "user-gone", status: 401 });

            lookup.mockRejectedValueOnce(new Error("database unavailable"));
            await expect(delegatedUser({ appUser: serviceUserOf(GRANTED), token, signedHeaders: SIGNED })).rejects.toThrow("database unavailable");
        });

        it("refuses a token naming an app's service user (403 not-a-person)", async () => {
            const service = serviceUserOf(UNGRANTED);
            const now = Math.floor(Date.now() / 1000);
            const token = signDelegatedToken({ userHid: service._hid.toString(), appHid: GRANTED._hid.toString(), issuedAt: now, expiresAt: now + 60 });
            jest.spyOn(UserService.getInstance(), "getUserById").mockResolvedValue(service);

            const result = await delegatedUser({ appUser: serviceUserOf(GRANTED), token, signedHeaders: SIGNED });

            expect(result).toEqual({ refusal: "not-a-person", status: 403 });
        });
    });
});
