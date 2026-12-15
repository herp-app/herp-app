import { jest } from "@jest/globals";
import type User from "../../../system/user/User.js";
import type { IValues } from "../../../system/fields/BaseCollection.js";
import Fastify from "fastify";
import { errorHandling } from "../general/errorHandling.js";
import { routeContent } from "./content.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import PermissionError from "../../../system/permissions/PermissionError.js";

/**
 * @file Spec of the content write routes' flags: `?skipVersion=true` on an update reaches the
 * resolver as the caller's request (never as the platform's trusted skipVersion), and
 * `?skipWorkflowTriggering=true` on a create, update or delete reaches it the same way. A missing or
 * false flag asks for nothing, and the resolver's refusal answers 403 — the routes check no
 * permission themselves. `?keepAuditFields=true` on an update reaches the resolver as the caller's
 * request to keep the record's editor and save time.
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

    describe("skipWorkflowTriggering", () => {
        const LIST_URL = "/api/content/email/conversations";

        /** Records what the resolver's create, update and delete were asked, each answering a record. */
        function resolverRecords(): Array<Record<string, unknown>> {
            const calls: Array<Record<string, unknown>> = [];
            const answer = async (args: object) => {
                calls.push(args as Record<string, unknown>);
                return { _hid: RECORD };
            };
            jest.spyOn(ContentResolver.getInstance(), "createContent").mockImplementation(answer);
            jest.spyOn(ContentResolver.getInstance(), "updateContent").mockImplementation(answer);
            jest.spyOn(ContentResolver.getInstance(), "deleteContent").mockImplementation(answer);
            return calls;
        }

        it("hands ?skipWorkflowTriggering=true of a create, an update and a delete to the resolver as the caller's request", async () => {
            const calls = resolverRecords();

            const responses = [
                await fastify.inject({ method: "POST", url: `${LIST_URL}?skipWorkflowTriggering=true`, payload: { summary: "x" } }),
                await fastify.inject({ method: "PUT", url: `${URL}?skipWorkflowTriggering=true`, payload: { summary: "x" } }),
                await fastify.inject({ method: "DELETE", url: `${URL}?skipWorkflowTriggering=true` }),
            ];

            expect(responses.map((response) => response.statusCode)).toEqual([200, 200, 200]);
            expect(calls).toHaveLength(3);
            for (const call of calls) {
                expect(call).toMatchObject({ user: USER, bundle: "email", entity: "conversations", requestedSkipWorkflowTriggering: true });
                expect(call).not.toHaveProperty("requestedSkipVersion");
            }
        });

        it("asks for nothing without the flag or with skipWorkflowTriggering=false", async () => {
            const calls = resolverRecords();

            await fastify.inject({ method: "POST", url: LIST_URL, payload: { summary: "x" } });
            await fastify.inject({ method: "POST", url: `${LIST_URL}?skipWorkflowTriggering=false`, payload: { summary: "x" } });
            await fastify.inject({ method: "PUT", url: `${URL}?skipWorkflowTriggering=false`, payload: { summary: "x" } });
            await fastify.inject({ method: "DELETE", url: `${URL}?skipWorkflowTriggering=false` });

            expect(calls).toHaveLength(4);
            for (const call of calls) {
                expect(call).not.toHaveProperty("requestedSkipWorkflowTriggering");
            }
        });

        it("answers the resolver's refusal of the flag with 403", async () => {
            jest.spyOn(ContentResolver.getInstance(), "createContent").mockRejectedValue(new PermissionError({
                label: "Permissions to write content without starting workflows", type: "allow", schema: "Special__content__skipWorkflowTriggering", actions: ["create"],
            }));

            const response = await fastify.inject({ method: "POST", url: `${LIST_URL}?skipWorkflowTriggering=true`, payload: { summary: "x" } });

            expect(response.statusCode).toBe(403);
        });
    });

    describe("keepAuditFields", () => {
        it("hands ?keepAuditFields=true of an update to the resolver as the caller's request", async () => {
            const calls: Array<Record<string, unknown>> = [];
            jest.spyOn(ContentResolver.getInstance(), "updateContent").mockImplementation(async (args: object) => {
                calls.push(args as Record<string, unknown>);
                return { _hid: RECORD };
            });

            const responses = [
                await fastify.inject({ method: "PUT", url: `${URL}?keepAuditFields=true&skipWorkflowTriggering=true`, payload: { summary: "x" } }),
                await fastify.inject({ method: "PUT", url: `${URL}?keepAuditFields=false`, payload: { summary: "x" } }),
                await fastify.inject({ method: "PUT", url: URL, payload: { summary: "x" } }),
            ];

            expect(responses.map((response) => response.statusCode)).toEqual([200, 200, 200]);
            expect(calls[0]).toMatchObject({ user: USER, requestedKeepAuditFields: true, requestedSkipWorkflowTriggering: true });
            expect(calls[1]).not.toHaveProperty("requestedKeepAuditFields");
            expect(calls[2]).not.toHaveProperty("requestedKeepAuditFields");
        });

        it("answers the resolver's refusal of the flag with 403", async () => {
            jest.spyOn(ContentResolver.getInstance(), "updateContent").mockRejectedValue(new PermissionError({
                label: "Permissions to override the audit fields (createdBy/createdAt/updatedBy/updatedAt)", type: "allow", schema: "Special__content__createdFields", actions: ["update"],
            }));

            const response = await fastify.inject({ method: "PUT", url: `${URL}?keepAuditFields=true`, payload: { summary: "x" } });

            expect(response.statusCode).toBe(403);
        });
    });
});
