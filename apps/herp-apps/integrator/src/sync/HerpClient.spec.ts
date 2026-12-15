import { describe, it, expect, jest } from "@jest/globals";
import { contentTypeOf, toHid } from "herp-types";
import { createHerpClientFromApp, withoutWorkflowTriggering, type IHerpConnectorLike, type IHerpRest } from "./HerpClient.js";
import { InMemoryHerpClient } from "./InMemoryHerpClient.js";

/**
 * @file Covers `createHerpClientFromApp`. A fake connector records the calls the specs check, so
 * they can see which content and rest calls the client makes and what it gives back, the write
 * options (start no workflow) included. `withoutWorkflowTriggering` wraps a client so that every
 * write of it asks to start no workflow.
 */

interface RecordedCall {
    method: string;
    path: string;
    body?: unknown;
    options?: unknown;
}

function buildFakeConnector(): { connector: IHerpConnectorLike; calls: RecordedCall[] } {
    const calls: RecordedCall[] = [];
    const rest: IHerpRest = {
        get: async <T>(path: string) => {
            calls.push({ method: "rest.get", path });
            return { data: { ok: true } as T };
        },
        post: async <T>(path: string, content: unknown) => {
            calls.push({ method: "rest.post", path, body: content });
            return { data: { ok: true } as T };
        },
        put: async <T>(path: string, content: unknown) => {
            calls.push({ method: "rest.put", path, body: content });
            return { data: { ok: true } as T };
        },
        delete: async <T>(path: string) => {
            calls.push({ method: "rest.delete", path });
            return { data: { ok: true } as T };
        },
    };
    const connector: IHerpConnectorLike = {
        content: {
            async list() {
                return { data: [] };
            },
            // Mirrors the REAL api: raw lists deliver FLAT documents
            // ({_hid, ...fields}), NOT {_hid, values} envelopes.
            async listRaw(bundle, entity, opts) {
                calls.push({ method: "content.listRaw", path: `${bundle}/${entity}`, body: opts });
                return {
                    data: [
                        { _hid: toHid(contentTypeOf(bundle, entity), "1"), averpId: 7, title: "Flat Doc" },
                    ],
                };
            },
            async get(hid) {
                calls.push({ method: "content.get", path: hid });
                return { _hid: hid, values: { name: "x" }, async save() {} };
            },
            // Mirrors the REAL api: the PUT answers with the stored FLAT document.
            async updateRaw(hid, values, options) {
                calls.push({ method: "content.updateRaw", path: hid, body: values, ...(options ? { options } : {}) });
                return { _hid: hid, ...values, computed: "by-server" };
            },
            async create(bundle, entity, values, options) {
                calls.push({ method: "content.create", path: `${bundle}/${entity}`, body: values, ...(options ? { options } : {}) });
                return { _hid: toHid(contentTypeOf(bundle, entity), "1"), values, async save() {} };
            },
            async delete(hid, options) {
                calls.push({ method: "content.delete", path: hid, ...(options ? { options } : {}) });
                return {};
            },
        },
        rest,
    };
    return { connector, calls };
}

describe("createHerpClientFromApp", () => {
    it("throws when the connector is not available", () => {
        expect(() => createHerpClientFromApp({})).toThrow(/connector/);
    });

    it("hands the option to start no workflow to the connector's create, update and delete", async () => {
        const { connector, calls } = buildFakeConnector();
        const client = createHerpClientFromApp({ connector });
        const quiet = { skipWorkflowTriggering: true };

        await client.create("masterdata", "things", { name: "a" }, quiet);
        await client.update("Content__masterdata__things.1", { name: "b" }, quiet);
        await client.delete("Content__masterdata__things.1", quiet);

        expect(calls.map((call) => [call.method, call.options])).toEqual([
            ["content.create", quiet],
            ["content.updateRaw", quiet],
            ["content.delete", quiet],
        ]);
    });

    it("refuses a write without workflows on a connector that cannot send the flag", async () => {
        const { connector } = buildFakeConnector();
        delete (connector.content as { updateRaw?: unknown }).updateRaw;
        const client = createHerpClientFromApp({ connector });

        await expect(client.update("Content__masterdata__things.1", { name: "b" }, { skipWorkflowTriggering: true }))
            .rejects.toThrow(/workflow/);
    });

    it("exposes delete on the content surface", async () => {
        const { connector, calls } = buildFakeConnector();
        const client = createHerpClientFromApp({ connector });
        await client.delete("Content__masterdata__things.1");
        expect(calls).toEqual([
            { method: "content.delete", path: "Content__masterdata__things.1" },
        ]);
    });

    it("re-shapes flat raw api documents into the {_hid, values} envelope", async () => {
        // The api's raw list returns flat docs; without this normalization
        // every `.values` read in the engine was silently undefined against
        // the live api (merges degraded to overwrites, hooks saw nothing).
        const { connector } = buildFakeConnector();
        const client = createHerpClientFromApp({ connector });
        const result = await client.listRaw("masterdata", "productVariant", {});
        expect(result.data).toEqual([
            {
                _hid: "Content__masterdata__productVariant.1",
                values: { averpId: 7, title: "Flat Doc" },
            },
        ]);
    });

    it("passes paging options through to the connector's raw list", async () => {
        const { connector, calls } = buildFakeConnector();
        const client = createHerpClientFromApp({ connector });
        await client.listRaw("masterdata", "productVariant", {
            limit: 500,
            skip: 1000,
            sort: '{"averpId":1}',
        });
        expect(calls).toEqual([
            {
                method: "content.listRaw",
                path: "masterdata/productVariant",
                body: { limit: 500, skip: 1000, sort: '{"averpId":1}' },
            },
        ]);
    });

    it("surfaces generic signed REST access without extra wrapping", async () => {
        const { connector, calls } = buildFakeConnector();
        const client = createHerpClientFromApp({ connector });

        const posted = await client.rest.post<{ ok: boolean }>(
            "/vocabularies/colors/terms",
            { name: "teal" },
        );
        expect(posted.data.ok).toBe(true);
        await client.rest.get("/vocabularies/colors");
        await client.rest.delete("/vocabularies/colors/terms/teal");

        expect(calls).toEqual([
            { method: "rest.post", path: "/vocabularies/colors/terms", body: { name: "teal" } },
            { method: "rest.get", path: "/vocabularies/colors" },
            { method: "rest.delete", path: "/vocabularies/colors/terms/teal" },
        ]);
    });

    it("updates through one raw PUT and hands the STORED document back (no read before, no re-fetch)", async () => {
        const { connector, calls } = buildFakeConnector();
        const client = createHerpClientFromApp({ connector });
        const saved = await client.update("Content__masterdata__things.1", { name: "new" });
        expect(calls.map((c) => c.method)).toEqual(["content.updateRaw"]);
        expect(saved).toEqual({ _hid: "Content__masterdata__things.1", values: { name: "new", computed: "by-server" } });
    });

    it("falls back to get + save when the connector has no updateRaw", async () => {
        const { connector, calls } = buildFakeConnector();
        delete (connector.content as { updateRaw?: unknown }).updateRaw;
        const client = createHerpClientFromApp({ connector });
        const saved = await client.update("Content__masterdata__things.1", { name: "new" });
        expect(calls.map((c) => c.method)).toEqual(["content.get"]);
        expect(saved.values).toEqual({ name: "new" });
    });
});

describe("withoutWorkflowTriggering", () => {
    it("asks every write of the wrapped client to start no workflow and leaves the reads alone", async () => {
        const herp = new InMemoryHerpClient();
        const quiet = withoutWorkflowTriggering(herp);
        const create = jest.spyOn(herp, "create");
        const update = jest.spyOn(herp, "update");
        const remove = jest.spyOn(herp, "delete");

        const created = await quiet.create("masterdata", "things", { name: "a" });
        await quiet.update(created._hid, { name: "b" });
        expect((await quiet.listRaw("masterdata", "things", {})).data[0]?.values.name).toBe("b");
        await quiet.delete(created._hid);

        const flag = { skipWorkflowTriggering: true };
        expect(create.mock.calls[0]?.[3]).toEqual(flag);
        expect(update.mock.calls[0]?.[2]).toEqual(flag);
        expect(remove.mock.calls[0]?.[1]).toEqual(flag);
        expect(quiet.rest).toBe(herp.rest);
    });

    it("keeps the caller's own write options beside the flag", async () => {
        const herp = new InMemoryHerpClient();
        const quiet = withoutWorkflowTriggering(herp);
        const update = jest.spyOn(herp, "update");

        const created = await quiet.create("masterdata", "things", { name: "a" });
        await quiet.update(created._hid, { name: "b" }, { keepAuditFields: true });

        expect(update.mock.calls[0]?.[2]).toEqual({ keepAuditFields: true, skipWorkflowTriggering: true });
    });
});

describe("createHerpClientFromApp keepAuditFields", () => {
    it("hands the option to keep the audit fields to the connector's update", async () => {
        const { connector, calls } = buildFakeConnector();
        const client = createHerpClientFromApp({ connector });

        await client.update("Content__masterdata__things.1", { name: "b" }, { keepAuditFields: true });

        expect(calls.map((call) => [call.method, call.options])).toEqual([["content.updateRaw", { keepAuditFields: true }]]);
    });

    it("refuses it on a connector that cannot send the flag", async () => {
        const { connector } = buildFakeConnector();
        delete (connector.content as { updateRaw?: unknown }).updateRaw;
        const client = createHerpClientFromApp({ connector });

        await expect(client.update("Content__masterdata__things.1", { name: "b" }, { keepAuditFields: true }))
            .rejects.toThrow(/audit/);
    });
});
