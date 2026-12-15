import { describe, expect, it } from "@jest/globals";
import type { IAppTask, IAppTaskResponse, IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { IDefaultTemplatesResult, IPdfTemplatesClient } from "./createDefaultTemplates.js";
import { createDefaultTemplates } from "./createDefaultTemplates.js";
import { registerCreateDefaultTemplatesTask } from "./createDefaultTemplatesTask.js";

/**
 * @file Specs of the app task "Create default PDF templates": it creates the templates
 * orderConfirmation and quote in the pdf app, the quote only with the feature Inquiries, never
 * overwrites a template, and creates nothing without the pdf app.
 */

const VERSION = "0.3.0";

interface IFakeOptions {
    /** Template records that exist already. */
    templates?: Array<IValues>;
    /** The pdf app is not installed: its content type answers no list. */
    pdfMissing?: boolean;
    /** The feature Inquiries is not installed: the inquiry content type answers no list. */
    inquiriesMissing?: boolean;
    /** Keys whose create fails. */
    failingKeys?: Array<string>;
}

interface ICreateCall {
    bundle: string;
    entity: string;
    content: IValues;
}

/** A content client over an in-memory list of template records. */
function fakeClient(options: IFakeOptions = {}): IPdfTemplatesClient & { created: Array<ICreateCall>; records: Array<IValues> } {
    const records: Array<IValues> = [...(options.templates ?? [])];
    const created: Array<ICreateCall> = [];
    return {
        created,
        records,
        async listRaw<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString): Promise<IListResponse<T>> {
            if (bundle === "pdf" && entity === "pdfTemplate") {
                if (options.pdfMissing) throw new Error("Request failed with status code 500");
                const filter = params?.filter ? (JSON.parse(params.filter) as { fields?: { templateKey?: { $in?: Array<string> } } }) : {};
                const keys = filter.fields?.templateKey?.$in;
                const data = records.filter((record) => keys === undefined || keys.includes(String(record.templateKey)));
                return { data: data as Array<T>, length: data.length };
            }
            if (bundle === "ordermanagement" && entity === "inquiry") {
                if (options.inquiriesMissing) throw new Error("Request failed with status code 500");
                return { data: [], length: 0 };
            }
            throw new Error(`unexpected list of ${bundle}/${entity}`);
        },
        async createRaw<T extends IValues>(bundle: string, entity: string, content: Omit<T, "_hid">): Promise<T> {
            const values = content as IValues;
            if (options.failingKeys?.includes(String(values.templateKey))) {
                throw new Error("Request failed with status code 403");
            }
            const record = { ...values, _hid: `Content__${bundle}__${entity}.${String(created.length + 1).padStart(24, "0")}` };
            created.push({ bundle, entity, content: values });
            records.push(record);
            return record as T;
        },
    };
}

const keysOf = (calls: Array<ICreateCall>): Array<string> => calls.map((call) => String(call.content.templateKey));

describe("createDefaultTemplates", () => {

    it("creates the order confirmation and the quote, active and without stationery, when none exists", async () => {
        const client = fakeClient();

        const result = await createDefaultTemplates(client, VERSION);

        expect(keysOf(client.created)).toEqual(["orderConfirmation", "quote"]);
        for (const call of client.created) {
            expect(call.bundle).toBe("pdf");
            expect(call.entity).toBe("pdfTemplate");
            expect(call.content.templateActive).toBe(true);
            expect(typeof call.content.templateName).toBe("string");
            expect(call.content.templateStationery).toBeUndefined();
            // The pdf app parses the stored text, so it has to be a JSON block document.
            const document = JSON.parse(String(call.content.templateDocument)) as { blocks?: unknown; page?: { stationery?: unknown } };
            expect(Array.isArray(document.blocks)).toBe(true);
            expect(document.page?.stationery).toBeUndefined();
        }
        expect(result.created.map((entry) => entry.key)).toEqual(["orderConfirmation", "quote"]);
        expect(result.created.every((entry) => entry.active)).toBe(true);
        expect(result.skipped).toEqual([]);
        expect(result.message).toContain("orderConfirmation");
        expect(result.message).toContain("quote");
    });

    it("skips the quote when the feature Inquiries is not installed", async () => {
        const client = fakeClient({ inquiriesMissing: true });

        const result = await createDefaultTemplates(client, VERSION);

        expect(keysOf(client.created)).toEqual(["orderConfirmation"]);
        expect(result.skipped).toEqual([{ key: "quote", reason: expect.stringContaining("Inquiries") }]);
        expect(result.message).toContain("Inquiries");
    });

    it("never overwrites: the new version goes inactive under the key with the app version", async () => {
        const own = { _hid: "Content__pdf__pdfTemplate.6b0000000000000000000001", templateKey: "orderConfirmation", templateName: "Our confirmation", templateDocument: "{\"blocks\":[]}", templateActive: true };
        const client = fakeClient({ templates: [own] });

        const result = await createDefaultTemplates(client, VERSION);

        expect(keysOf(client.created)).toEqual(["orderConfirmationV030", "quote"]);
        // The machine-name widget of the key field keeps letters and digits only, at most 32.
        expect(keysOf(client.created)[0]).toMatch(/^[a-zA-Z0-9]{1,32}$/);
        expect(client.created[0]?.content.templateActive).toBe(false);
        expect(client.created[1]?.content.templateActive).toBe(true);
        // The admin's template is left as it was.
        expect(client.records[0]).toEqual(own);
        expect(result.created).toEqual([
            expect.objectContaining({ key: "orderConfirmationV030", active: false }),
            expect.objectContaining({ key: "quote", active: true }),
        ]);
        expect(result.message).toContain("inactive");
    });

    it("creates nothing for a key whose versioned key exists too", async () => {
        const client = fakeClient({
            templates: [
                { _hid: "Content__pdf__pdfTemplate.6b0000000000000000000001", templateKey: "orderConfirmation" },
                { _hid: "Content__pdf__pdfTemplate.6b0000000000000000000002", templateKey: "orderConfirmationV030" },
            ],
        });

        const result = await createDefaultTemplates(client, VERSION);

        expect(keysOf(client.created)).toEqual(["quote"]);
        expect(result.skipped).toEqual([{ key: "orderConfirmation", reason: expect.stringContaining("orderConfirmationV030") }]);
    });

    it("ends with a clear message and creates nothing without the pdf app", async () => {
        const client = fakeClient({ pdfMissing: true });

        const result = await createDefaultTemplates(client, VERSION);

        expect(client.created).toEqual([]);
        expect(result.created).toEqual([]);
        expect(result.message).toContain("PDF Documents app");
        expect(result.message).toContain("not installed");
    });

    it("reports a template it could not create and goes on with the next", async () => {
        const client = fakeClient({ failingKeys: ["orderConfirmation"] });

        const result = await createDefaultTemplates(client, VERSION);

        expect(keysOf(client.created)).toEqual(["quote"]);
        expect(result.skipped).toEqual([{ key: "orderConfirmation", reason: expect.stringContaining("403") }]);
    });
});

describe("registerCreateDefaultTemplatesTask", () => {

    type Handler = () => Promise<IAppTaskResponse<IDefaultTemplatesResult | null>>;

    /** A host that keeps the registered task and its handlers. */
    function fakeHost() {
        const registered: { configuration?: IAppTask; start?: Handler; status?: Handler } = {};
        return {
            registered,
            task<Start, Status = Start>(configuration: IAppTask) {
                registered.configuration = configuration;
                return {
                    onStart(callback: () => Promise<IAppTaskResponse<Start>>) { registered.start = callback as unknown as Handler; },
                    onStatus(callback: () => Promise<IAppTaskResponse<Status>>) { registered.status = callback as unknown as Handler; },
                };
            },
        };
    }

    it("registers the task with a confirmation dialog", () => {
        const host = fakeHost();

        registerCreateDefaultTemplatesTask(host, fakeClient(), VERSION);

        expect(host.registered.configuration).toEqual(expect.objectContaining({
            title: "Create default PDF templates",
            confirmDialogTitle: expect.any(String),
            confirmDialogText: expect.stringContaining("never"),
        }));
        expect(host.registered.configuration?.confirmDialogText).toContain("quoteV030");
    });

    it("answers the start with the result and the status with the last run", async () => {
        const host = fakeHost();
        const client = fakeClient();
        registerCreateDefaultTemplatesTask(host, client, VERSION);

        expect(await host.registered.status?.()).toEqual({ done: true, data: null });
        const started = await host.registered.start?.();

        expect(started?.done).toBe(true);
        expect(started?.data?.created.map((entry) => entry.key)).toEqual(["orderConfirmation", "quote"]);
        expect(await host.registered.status?.()).toEqual(started);
    });

    it("lets a second start join the run in flight instead of creating twice", async () => {
        const host = fakeHost();
        const client = fakeClient();
        registerCreateDefaultTemplatesTask(host, client, VERSION);

        const [first, second] = await Promise.all([host.registered.start?.(), host.registered.start?.()]);

        expect(keysOf(client.created)).toEqual(["orderConfirmation", "quote"]);
        expect(second).toEqual(first);
    });
});
