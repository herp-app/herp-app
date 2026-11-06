import { jest } from "@jest/globals";
import type User from "../../../system/user/User.js";
import type { IValues } from "../../../system/fields/BaseCollection.js";
import Fastify from "fastify";
import { errorHandling } from "../general/errorHandling.js";
import { routeContent } from "./content.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import PermissionError from "../../../system/permissions/PermissionError.js";

/**
 * @file Spec of the content update route's `skipVersion` flag: `?skipVersion=true` reaches the
 * resolver as the caller's request (never as the platform's trusted skipVersion), a missing or
 * false flag asks for nothing, and the resolver's refusal answers 403 — the route checks no
 * permission itself.
 */

const RECORD = "Content__email__conversations.6ad000000000000000000001";
const URL = `/api/content/email/conversations/${RECORD}`;
const USER = { _hid: "Content__system__users.6ad000000000000000000009" } as unknown as User;

type UpdateArgs = Parameters<ContentResolver["updateContent"]>[0];

describe("content update route", () => {
    const fastify = Fastify();

    beforeAll(async () => {
        errorHandling(fastify);
        // Stands in for the authentication, which sets the verified user.
        fastify.addHook("onRequest", (request, _reply, done) => {
            request.User = USER;
            done();
        });
        routeContent(fastify);
        await fastify.ready();
    });

    afterAll(async () => {
        await fastify.close();
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    /** Lets the resolver answer every update with the given values and records what it was asked. */
    function resolverAnswers(values: IValues): Array<UpdateArgs> {
        const calls: Array<UpdateArgs> = [];
        jest.spyOn(ContentResolver.getInstance(), "updateContent").mockImplementation(async (args) => {
            calls.push(args);
            return values;
        });
        return calls;
    }

    it("hands ?skipVersion=true to the resolver as the caller's request, the body as the content", async () => {
        const calls = resolverAnswers({ _hid: RECORD, summary: "Two mails" });

        const response = await fastify.inject({ method: "PUT", url: `${URL}?skipVersion=true`, payload: { summary: "Two mails" } });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({ _hid: RECORD, summary: "Two mails" });
        expect(calls).toHaveLength(1);
        expect(calls[0]).toMatchObject({ user: USER, bundle: "email", entity: "conversations", id: RECORD, content: { summary: "Two mails" }, requestedSkipVersion: true });
        expect(calls[0]).not.toHaveProperty("skipVersion");
    });

    it("asks for nothing without the flag or with skipVersion=false", async () => {
        const calls = resolverAnswers({ _hid: RECORD });

        await fastify.inject({ method: "PUT", url: URL, payload: { summary: "x" } });
        await fastify.inject({ method: "PUT", url: `${URL}?skipVersion=false`, payload: { summary: "x" } });

        expect(calls).toHaveLength(2);
        for (const call of calls) {
            expect(call).not.toHaveProperty("requestedSkipVersion");
            expect(call).not.toHaveProperty("skipVersion");
        }
    });

    it("answers the resolver's refusal of the flag with 403", async () => {
        jest.spyOn(ContentResolver.getInstance(), "updateContent").mockRejectedValue(new PermissionError({
            label: "Permissions to update content without recording a version", type: "allow", schema: "Special__content__skipVersion", actions: ["update"],
        }));

        const response = await fastify.inject({ method: "PUT", url: `${URL}?skipVersion=true`, payload: { summary: "x" } });

        expect(response.statusCode).toBe(403);
    });
});
