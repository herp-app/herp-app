import { describe, it, expect } from "@jest/globals";
import { createHerpClientFromApp, type IHerpConnectorLike, type IHerpRest } from "./HerpClient.js";

interface RecordedCall {
    method: string;
    path: string;
    body?: unknown;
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
            async listRaw() {
                return { data: [] };
            },
            async get(hid) {
                return { _hid: hid, values: { name: "x" }, async save() {} };
            },
            async create(bundle, entity, values) {
                return { _hid: `Content__${bundle}__${entity}.1`, values, async save() {} };
            },
            async delete(hid) {
                calls.push({ method: "content.delete", path: hid });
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

    it("exposes delete on the content surface", async () => {
        const { connector, calls } = buildFakeConnector();
        const client = createHerpClientFromApp({ connector });
        await client.delete("Content__masterdata__things.1");
        expect(calls).toEqual([
            { method: "content.delete", path: "Content__masterdata__things.1" },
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
});
