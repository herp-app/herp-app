import type { FastifyReply, FastifyRequest } from "fastify";
import type User from "../../../system/user/User.js";
import type { DelegationResult } from "../../../system/apps/delegation/userDelegation.js";
import { jest } from "@jest/globals";

/**
 * @file Specs of the delegation step after the authentication chain: signedHeadersOf reads the
 * signed-headers list exactly as fastify-api-key does (and refuses a repeated parameter), and
 * applyDelegatedUser leaves a request without a user token alone, refuses a token that is not
 * carried by an api-key signature or is not one string, and either swaps in the token's user or
 * answers the refusal — calling `done` at most once.
 */

type DelegatedUserArgs = { appUser: User; token: string; signedHeaders: ReadonlyArray<string> };
const delegatedUser = jest.fn<(args: DelegatedUserArgs) => Promise<DelegationResult>>();

// The token checks themselves are userDelegation's (and its spec's); here only the step's wiring counts.
jest.unstable_mockModule("../../../system/apps/delegation/userDelegation.js", () => ({ delegatedUser }));

const { applyDelegatedUser, signedHeadersOf } = await import("./delegatedUser.js");

/** The Authorization header herp-connect's `asUser` view sends. */
const AS_USER = 'Signature keyId="6ace024668df96107d6dd0a5",algorithm="hmac-sha256",headers="(request-target) host x-herp-user-token",signature="c2lnbmF0dXJl"';
/** The Authorization header herp-connect sends without a user token. */
const PLAIN = 'Signature keyId="6ace024668df96107d6dd0a5",algorithm="hmac-sha256",headers="(request-target) host",signature="c2lnbmF0dXJl"';

describe("signedHeadersOf", () => {

    it("reads the list herp-connect signs", () => {
        expect(signedHeadersOf(AS_USER)).toEqual(["(request-target)", "host", "x-herp-user-token"]);
        expect(signedHeadersOf(PLAIN)).toEqual(["(request-target)", "host"]);
    });

    it("refuses a headers parameter named twice, in either order", () => {
        expect(signedHeadersOf('Signature keyId="k",algorithm="hmac-sha256",headers="(request-target) host x-herp-user-token",headers="(request-target) host",signature="s"')).toEqual([]);
        expect(signedHeadersOf('Signature keyId="k",algorithm="hmac-sha256",headers="(request-target) host",headers="(request-target) host x-herp-user-token",signature="s"')).toEqual([]);
        expect(signedHeadersOf('Signature keyId="k",algorithm="hmac-sha256",HEADERS="(request-target) host",headers="(request-target) host x-herp-user-token",signature="s"')).toEqual([]);
    });

    it("refuses any other parameter named twice", () => {
        expect(signedHeadersOf('Signature keyId="k",keyId="j",algorithm="hmac-sha256",headers="(request-target) host x-herp-user-token",signature="s"')).toEqual([]);
    });

    it("does not read headers= after a space, as the library does not: the default list", () => {
        expect(signedHeadersOf('Signature keyId="k",algorithm="hmac-sha256", headers="(request-target) host x-herp-user-token",signature="s"')).toEqual(["date"]);
    });

    it("judges the headers parameter the library reads, not one hidden in another key", () => {
        expect(signedHeadersOf('Signature x headers="(request-target) host x-herp-user-token",keyId="k",headers="(request-target) host",signature="s"'))
            .toEqual(["(request-target)", "host"]);
    });

    it("falls back to date without a headers parameter, and lowercases like the library", () => {
        expect(signedHeadersOf('Signature keyId="k",algorithm="hmac-sha256",signature="s"')).toEqual(["date"]);
        expect(signedHeadersOf('Signature keyId="k",algorithm="hmac-sha256",headers="",signature="s"')).toEqual(["date"]);
        expect(signedHeadersOf('signature keyId="k",Headers="(Request-Target) Host X-Herp-User-Token",signature="s"')).toEqual(["(request-target)", "host", "x-herp-user-token"]);
    });

    it("reads nothing from another scheme or no header", () => {
        expect(signedHeadersOf("Bearer eyJhbGciOiJIUzI1NiJ9.e30.x")).toEqual([]);
        expect(signedHeadersOf("Basic dXNlcjpwYXNz")).toEqual([]);
        expect(signedHeadersOf("")).toEqual([]);
        expect(signedHeadersOf(undefined)).toEqual([]);
    });
});

describe("applyDelegatedUser", () => {

    const APP_USER = { _hid: "Content__system__users.aa0000000000000000000001" } as unknown as User;
    const ALICE = { _hid: "Content__system__users.aa0000000000000000000002" } as unknown as User;
    const APP = "App.aa0000000000000000000003";

    interface IRun {
        request: FastifyRequest;
        status?: number;
        body?: unknown;
        doneCalls: Array<Array<Error | undefined>>;
    }

    /**
     * Runs the step on a stand-in request and waits until it either called `done` or sent a reply,
     * then a little longer, so a second call would still be seen.
     */
    async function run(headers: Record<string, string | Array<string>>, credential: FastifyRequest["credential"]): Promise<IRun> {
        const request = { headers, credential, User: APP_USER } as unknown as FastifyRequest;
        const outcome: IRun = { request, doneCalls: [] };
        await new Promise<void>((settled) => {
            const reply = {
                code(status: number) {
                    outcome.status = status;
                    return reply;
                },
                send(body: unknown) {
                    outcome.body = body;
                    settled();
                    return reply;
                },
            };
            applyDelegatedUser(request, reply as unknown as FastifyReply, (...args: Array<Error | undefined>) => {
                outcome.doneCalls.push(args);
                settled();
            });
        });
        await new Promise((resolve) => setTimeout(resolve, 10));
        return outcome;
    }

    afterEach(() => {
        delegatedUser.mockReset();
    });

    it("leaves a request without a user token alone", async () => {
        const outcome = await run({ authorization: PLAIN }, { kind: "apiKey" });

        expect(outcome.doneCalls).toEqual([[]]);
        expect(outcome.status).toBeUndefined();
        expect(outcome.request.User).toBe(APP_USER);
        expect(outcome.request.credential).toEqual({ kind: "apiKey" });
        expect(delegatedUser).not.toHaveBeenCalled();
    });

    it("refuses a token next to a bearer token or the media cookie (401 delegated-token-needs-signature)", async () => {
        for (const credential of [{ kind: "accessToken", paired: false } as const, undefined]) {
            const outcome = await run({ authorization: "Bearer x", "x-herp-user-token": "token" }, credential);

            expect(outcome.status).toBe(401);
            expect(outcome.body).toEqual({ reason: "delegated-token-needs-signature" });
            expect(outcome.doneCalls).toEqual([]);
        }
        expect(delegatedUser).not.toHaveBeenCalled();
    });

    it("refuses a repeated or an empty token header (401 delegated-invalid)", async () => {
        for (const token of [["one", "two"], ""]) {
            const outcome = await run({ authorization: AS_USER, "x-herp-user-token": token }, { kind: "apiKey" });

            expect(outcome.status).toBe(401);
            expect(outcome.body).toEqual({ reason: "delegated-invalid" });
            expect(outcome.doneCalls).toEqual([]);
        }
        expect(delegatedUser).not.toHaveBeenCalled();
    });

    it("swaps in the token's user and marks the credential delegated, calling done once", async () => {
        delegatedUser.mockResolvedValue({ user: ALICE, app: APP, expiresAt: 1_900_000_120 });

        const outcome = await run({ authorization: AS_USER, "x-herp-user-token": "token" }, { kind: "apiKey" });

        expect(delegatedUser).toHaveBeenCalledWith({ appUser: APP_USER, token: "token", signedHeaders: ["(request-target)", "host", "x-herp-user-token"] });
        expect(outcome.doneCalls).toEqual([[]]);
        expect(outcome.status).toBeUndefined();
        expect(outcome.request.User).toBe(ALICE);
        expect(outcome.request.credential).toEqual({ kind: "delegated", app: APP, expiresAt: 1_900_000_120 });
    });

    it("answers a refusal with its status and reason, and keeps the app's identity", async () => {
        delegatedUser.mockResolvedValue({ refusal: "unsigned", status: 401 });

        const outcome = await run({ authorization: PLAIN, "x-herp-user-token": "token" }, { kind: "apiKey" });

        expect(delegatedUser).toHaveBeenCalledWith({ appUser: APP_USER, token: "token", signedHeaders: ["(request-target)", "host"] });
        expect(outcome.status).toBe(401);
        expect(outcome.body).toEqual({ reason: "delegated-unsigned" });
        expect(outcome.doneCalls).toEqual([]);
        expect(outcome.request.User).toBe(APP_USER);
        expect(outcome.request.credential).toEqual({ kind: "apiKey" });

        delegatedUser.mockResolvedValue({ refusal: "not-granted", status: 403 });
        const forbidden = await run({ authorization: AS_USER, "x-herp-user-token": "token" }, { kind: "apiKey" });
        expect([forbidden.status, forbidden.body]).toEqual([403, { reason: "delegated-not-granted" }]);
    });

    it("passes a failed check on to done exactly once", async () => {
        const failure = new Error("database unavailable");
        delegatedUser.mockRejectedValue(failure);

        const outcome = await run({ authorization: AS_USER, "x-herp-user-token": "token" }, { kind: "apiKey" });

        expect(outcome.doneCalls).toEqual([[failure]]);
        expect(outcome.status).toBeUndefined();
        expect(outcome.request.User).toBe(APP_USER);
    });
});
