import { jest } from "@jest/globals";
import Fastify from "fastify";
import FastifyAuth from "@fastify/auth";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import type User from "../../../system/user/User.js";
import TestSetup from "../../../../test/TestSetup.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import * as Configs from "../../../serverconfig/index.js";
import UserService from "../../../system/user/UserService.js";
import { pluginCookie } from "./cookie.js";
import { pluginJwt } from "./jwt.js";

/**
 * @file Specs of the JWT authenticators (plugins/jwt.ts): access tokens load their user; refresh,
 * expired, foreign and embedded tokens are refused where they do not belong; and a delegated user
 * token (`act`, apps/delegation/userDelegation) authenticates nowhere as a bearer, not even with
 * `access` set beside it.
 */

/** Signed the way UserService signs the tokens it hands out at login. */
function accessToken(user: User, claims: Record<string, unknown> = {}): string {
    return jwt.sign({ id: user._hid.toString(), access: true, ...claims }, Configs.getServerConfigs().jwtSecret, { expiresIn: 60 });
}

function refreshToken(user: User): string {
    return jwt.sign({ id: user._hid.toString(), jti: crypto.randomUUID() }, Configs.getServerConfigs().jwtSecret, { expiresIn: 3600 });
}

/** Shaped like a delegated user token (userDelegation.signDelegatedToken): `act`, the app in `sid`, no `access`. */
function delegatedToken(user: User, claims: Record<string, unknown> = {}): string {
    const now = Math.floor(Date.now() / 1000);
    return jwt.sign({ id: user._hid.toString(), sid: "App.aa0000000000000000000001", act: true, iat: now, exp: now + 120, ...claims }, Configs.getServerConfigs().jwtSecret);
}

describe("pluginJwt: a request authenticates with an access token", () => {

    const test = new TestSetup();
    const fastify = Fastify();

    beforeAll(async () => {
        await test.beforeAll();
        pluginCookie(fastify);
        pluginJwt(fastify);
        const answer = async (request: { User: User }) => ({ user: request.User._hid.toString() });
        fastify.get("/api/probe", { onRequest: (request, reply, done) => fastify.authenticate(request, reply, done) }, answer);
        fastify.get("/api/assets/:id/blob", { onRequest: (request, reply, done) => fastify.authenticateMedia(request, reply, done) }, answer);
        fastify.get("/apps/:app/api/probe", { onRequest: (request, reply, done) => fastify.authenticateService(request, reply, done) }, answer);
        // Composed the way plugins/auth.ts composes it: an api key first, the access token last.
        await fastify.register(FastifyAuth);
        const refuseApiKey = (_request: unknown, _reply: unknown, done: (error?: Error) => void) => done(new Error("no api key"));
        const chain = fastify.auth([refuseApiKey, fastify.authenticate], { relation: "or" });
        fastify.get("/api/chain", { onRequest: (request, reply, done) => chain.call(fastify, request, reply, done) }, answer);
        await fastify.ready();
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await test.afterEach();
    });

    afterAll(async () => {
        await fastify.close();
        await test.afterAll();
    });

    /** A user getUserById answers with, as if it were stored. */
    function knownUser() {
        const user = test.createUser(ContentGenerator.users.user());
        const lookup = jest.spyOn(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        return { user, lookup };
    }

    it("loads the user an access token names", async () => {
        const { user, lookup } = knownUser();

        const response = await fastify.inject({ method: "GET", url: "/api/probe", headers: { authorization: `Bearer ${accessToken(user)}` } });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({ user: user._hid.toString() });
        expect(lookup).toHaveBeenCalledWith(user._hid.toString());
    });

    it("refuses the refresh token", async () => {
        const { user, lookup } = knownUser();

        const response = await fastify.inject({ method: "GET", url: "/api/probe", headers: { authorization: `Bearer ${refreshToken(user)}` } });

        expect(response.statusCode).toBe(401);
        expect(response.json()).toEqual({ reason: "unauthorized" });
        expect(lookup).not.toHaveBeenCalled();
    });

    it("answers 401 through the authentication chain when no credential holds", async () => {
        const { user } = knownUser();

        const accepted = await fastify.inject({ method: "GET", url: "/api/chain", headers: { authorization: `Bearer ${accessToken(user)}` } });
        const refused = await fastify.inject({ method: "GET", url: "/api/chain", headers: { authorization: `Bearer ${refreshToken(user)}` } });

        expect(accepted.statusCode).toBe(200);
        expect(refused.statusCode).toBe(401);
        expect(refused.json()).toEqual({ reason: "unauthorized" });
    });

    it("refuses an expired access token, a token signed with another secret and a request without a bearer token", async () => {
        const { user, lookup } = knownUser();
        const expired = jwt.sign({ id: user._hid.toString(), access: true, exp: Math.floor(Date.now() / 1000) - 60 }, Configs.getServerConfigs().jwtSecret);
        const foreign = jwt.sign({ id: user._hid.toString(), access: true }, "another-secret", { expiresIn: 60 });

        for (const headers of [
            { authorization: `Bearer ${expired}` },
            { authorization: `Bearer ${foreign}` },
            { authorization: `Signature keyId="6ace024668df96107d6dd0a5",algorithm="hmac-sha256",signature="x"` },
            {},
        ]) {
            const response = await fastify.inject({ method: "GET", url: "/api/probe", headers });
            expect(response.statusCode).toBe(401);
        }
        expect(lookup).not.toHaveBeenCalled();
    });

    it("reads a media request's access token from the x-accessToken cookie, never the refresh token", async () => {
        const { user } = knownUser();
        const url = "/api/assets/Asset.6ace024668df96107d6dd0a6/blob";

        const viaCookie = await fastify.inject({ method: "GET", url, cookies: { "x-accessToken": accessToken(user) } });
        const viaHeader = await fastify.inject({ method: "GET", url, headers: { authorization: `Bearer ${accessToken(user)}` } });
        const refreshInCookie = await fastify.inject({ method: "GET", url, cookies: { "x-accessToken": refreshToken(user) } });
        const refreshCookieOnly = await fastify.inject({ method: "GET", url, cookies: { "x-refreshToken": refreshToken(user) } });

        expect(viaCookie.statusCode).toBe(200);
        expect(viaHeader.statusCode).toBe(200);
        expect(refreshInCookie.statusCode).toBe(401);
        expect(refreshCookieOnly.statusCode).toBe(401);
    });

    it("lets an embedded token reach only the api of the app it is bound to", async () => {
        const { user } = knownUser();
        const headers = { authorization: `Bearer ${accessToken(user, { embedded: true, sid: "shop" })}` };

        const own = await fastify.inject({ method: "GET", url: "/apps/shop/api/probe", headers });
        const other = await fastify.inject({ method: "GET", url: "/apps/billing/api/probe", headers });

        expect(own.statusCode).toBe(200);
        expect(other.statusCode).toBe(403);
        expect(other.json()).toEqual({ reason: "forbidden" });
    });

    it("refuses an embedded token on every core route, media and the auth chain included", async () => {
        const { user } = knownUser();
        const embedded = accessToken(user, { embedded: true, sid: "shop" });
        const headers = { authorization: `Bearer ${embedded}` };

        const core = await fastify.inject({ method: "GET", url: "/api/probe", headers });
        const chain = await fastify.inject({ method: "GET", url: "/api/chain", headers });
        const media = await fastify.inject({ method: "GET", url: "/api/assets/Asset.6ace024668df96107d6dd0a6/blob", cookies: { "x-accessToken": embedded } });

        expect(core.statusCode).toBe(403);
        expect(chain.statusCode).toBe(403);
        expect(media.statusCode).toBe(403);
    });

    it("refuses a delegated user token as a bearer on every route, the app's own api included", async () => {
        const { user, lookup } = knownUser();
        const token = delegatedToken(user);
        const matching = delegatedToken(user, { sid: "shop" });
        const blob = "/api/assets/Asset.6ace024668df96107d6dd0a6/blob";

        for (const [url, bearer] of [
            ["/api/probe", token],
            [blob, token],
            ["/apps/shop/api/probe", token],
            ["/apps/shop/api/probe", matching],
            ["/api/chain", token],
        ] as Array<[string, string]>) {
            const response = await fastify.inject({ method: "GET", url, headers: { authorization: `Bearer ${bearer}` } });
            expect([url, response.statusCode]).toEqual([url, 401]);
        }
        const viaCookie = await fastify.inject({ method: "GET", url: blob, cookies: { "x-accessToken": token } });
        expect(viaCookie.statusCode).toBe(401);
        expect(lookup).not.toHaveBeenCalled();
    });

    it("refuses a token that carries act next to access", async () => {
        const { user, lookup } = knownUser();
        const both = accessToken(user, { act: true });
        const bothBound = accessToken(user, { act: true, embedded: true, sid: "shop" });

        for (const [url, bearer] of [
            ["/api/probe", both],
            ["/api/assets/Asset.6ace024668df96107d6dd0a6/blob", both],
            ["/apps/shop/api/probe", bothBound],
            ["/api/chain", both],
        ] as Array<[string, string]>) {
            const response = await fastify.inject({ method: "GET", url, headers: { authorization: `Bearer ${bearer}` } });
            expect([url, response.statusCode]).toEqual([url, 401]);
        }
        expect(lookup).not.toHaveBeenCalled();
    });
});
