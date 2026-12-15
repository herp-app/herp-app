import { describe, expect, it } from "@jest/globals";
import type { IAppTask, IAppTaskResponse, IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { IDefaultTemplatesResult, IPdfTemplatesClient } from "./createDefaultTemplates.js";
import { createDefaultTemplates } from "./createDefaultTemplates.js";
import { registerCreateDefaultTemplatesTask, registerCreateGermanTemplatesTask } from "./createDefaultTemplatesTask.js";
import { GERMAN_TEMPLATES } from "./defaultTemplates.js";

/**
 * @file Specs of the app tasks "Create default PDF template" and "Create German PDF template": they
 * create the template invoice in the pdf app, in English or in German, never change or remove a
 * template, and create nothing without the pdf app.
 */

const VERSION = "0.1.0";

interface IFakeOptions {
    /** Template records that exist already. */
    templates?: Array<IValues>;
    /** The pdf app is not installed: its content type answers no list. */
    pdfMissing?: boolean;
    /** Keys whose create fails. */
    failingKeys?: Array<string>;
}

interface ICreateCall {
    bundle: string;
    entity: string;
    content: Record<string, unknown>;
}

interface IListCall {
    bundle: string;
    entity: string;
    params?: RestApiQueryString;
}

type FakeClient = IPdfTemplatesClient & { created: Array<ICreateCall>; listed: Array<IListCall>; records: Array<IValues> };

/** A content client over an in-memory list of template records. It can only list and create. */
function fakeClient(options: IFakeOptions = {}): FakeClient {
    const records: Array<IValues> = [...(options.templates ?? [])];
    const created: Array<ICreateCall> = [];
    const listed: Array<IListCall> = [];
    return {
        created,
        listed,
        records,
        async listRaw<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString): Promise<IListResponse<T>> {
            listed.push({ bundle, entity, params });
            if (bundle !== "pdf" || entity !== "pdfTemplate") throw new Error(`unexpected list of ${bundle}/${entity}`);
            if (options.pdfMissing) throw new Error("Request failed with status code 500");
            const filter = params?.filter ? (JSON.parse(params.filter) as { fields?: { templateKey?: { $in?: Array<string> } } }) : {};
            const keys = filter.fields?.templateKey?.$in;
            const data = records.filter((record) => keys === undefined || keys.includes(String(record.templateKey)));
            return { data: data as Array<T>, length: data.length };
        },
        async createRaw<T extends IValues>(bundle: string, entity: string, content: Omit<T, "_hid">): Promise<T> {
            const values: Record<string, unknown> = content;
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

    it("creates the invoice template, active and without stationery, when none exists", async () => {
        const client = fakeClient();

        const result = await createDefaultTemplates(client, VERSION);

        expect(keysOf(client.created)).toEqual(["invoice"]);
        const call = client.created[0];
        expect(call?.bundle).toBe("pdf");
        expect(call?.entity).toBe("pdfTemplate");
        expect(call?.content.templateActive).toBe(true);
        expect(call?.content.templateName).toBe("Invoice");
        expect(String(call?.content.templateDescription).length).toBeGreaterThan(0);
        expect(call?.content.templateStationery).toBeUndefined();
        // The pdf app parses the stored text, so it has to be a JSON block document.
        const document = JSON.parse(String(call?.content.templateDocument)) as { blocks?: unknown; page?: { stationery?: unknown } };
        expect(Array.isArray(document.blocks)).toBe(true);
        expect(document.page?.stationery).toBeUndefined();
        expect(result.created).toEqual([{ key: "invoice", name: "Invoice", active: true, hid: "Content__pdf__pdfTemplate.000000000000000000000001" }]);
        expect(result.skipped).toEqual([]);
        expect(result.message).toBe("Created \"invoice\".");
    });

    it("asks only for the key and its versioned key", async () => {
        const client = fakeClient();

        await createDefaultTemplates(client, VERSION);

        expect(client.listed).toHaveLength(1);
        const filter = JSON.parse(String(client.listed[0]?.params?.filter)) as unknown;
        expect(filter).toEqual({ fields: { templateKey: { $in: ["invoice", "invoiceV010"] } } });
    });

    it("never overwrites: the new version goes inactive under the key with the app version", async () => {
        const own = { _hid: "Content__pdf__pdfTemplate.6b0000000000000000000001", templateKey: "invoice", templateName: "Our invoice", templateDocument: "{\"blocks\":[]}", templateActive: true };
        const client = fakeClient({ templates: [own] });

        const result = await createDefaultTemplates(client, VERSION);

        expect(keysOf(client.created)).toEqual(["invoiceV010"]);
        // The machine-name widget of the key field keeps letters and digits only, at most 32.
        expect(keysOf(client.created)[0]).toMatch(/^[a-zA-Z0-9]{1,32}$/);
        expect(client.created[0]?.content.templateActive).toBe(false);
        expect(client.created[0]?.content.templateName).toBe("Invoice (0.1.0)");
        expect(String(client.created[0]?.content.templateDescription)).toContain("inactive");
        // The admin's template is left as it was.
        expect(client.records[0]).toEqual(own);
        expect(result.created).toEqual([expect.objectContaining({ key: "invoiceV010", active: false })]);
        expect(result.message).toContain("inactive");
        expect(result.message).toContain("\"invoice\"");
    });

    it("creates nothing when the key and its versioned key exist", async () => {
        const client = fakeClient({
            templates: [
                { _hid: "Content__pdf__pdfTemplate.6b0000000000000000000001", templateKey: "invoice" },
                { _hid: "Content__pdf__pdfTemplate.6b0000000000000000000002", templateKey: "invoiceV010" },
            ],
        });

        const result = await createDefaultTemplates(client, VERSION);

        expect(client.created).toEqual([]);
        expect(result.created).toEqual([]);
        expect(result.skipped).toEqual([{ key: "invoice", reason: expect.stringContaining("invoiceV010") }]);
        expect(result.message).toContain("Skipped");
    });

    it("ends with a clear message and creates nothing without the pdf app", async () => {
        const client = fakeClient({ pdfMissing: true });

        const result = await createDefaultTemplates(client, VERSION);

        expect(client.created).toEqual([]);
        expect(result.created).toEqual([]);
        expect(result.skipped).toEqual([]);
        expect(result.message).toContain("PDF Documents app");
        expect(result.message).toContain("not installed");
    });

    it("reports a template it could not create", async () => {
        const client = fakeClient({ failingKeys: ["invoice"] });

        const result = await createDefaultTemplates(client, VERSION);

        expect(client.created).toEqual([]);
        expect(result.skipped).toEqual([{ key: "invoice", reason: expect.stringContaining("403") }]);
        expect(result.message).toContain("Could not create");
    });
});

describe("createDefaultTemplates with the German templates", () => {

    it("creates the German invoice template under the key invoice, active, when none exists", async () => {
        const client = fakeClient();

        const result = await createDefaultTemplates(client, VERSION, GERMAN_TEMPLATES);

        expect(keysOf(client.created)).toEqual(["invoice"]);
        expect(client.created[0]?.content.templateActive).toBe(true);
        expect(client.created[0]?.content.templateName).toBe("Invoice (German)");
        const document = JSON.parse(String(client.created[0]?.content.templateDocument)) as { locale?: string };
        expect(document.locale).toBe("de-DE");
        expect(String(client.created[0]?.content.templateDocument)).toContain("Rechnung");
        expect(result.message).toBe("Created \"invoice\".");
    });

    it("asks for the key and the German versioned key", async () => {
        const client = fakeClient();

        await createDefaultTemplates(client, VERSION, GERMAN_TEMPLATES);

        const filter = JSON.parse(String(client.listed[0]?.params?.filter)) as unknown;
        expect(filter).toEqual({ fields: { templateKey: { $in: ["invoice", "invoiceDeV010"] } } });
    });

    it("creates the German version inactive next to an existing invoice template, under its own versioned key", async () => {
        const english = { _hid: "Content__pdf__pdfTemplate.6b0000000000000000000001", templateKey: "invoice", templateName: "Invoice" };
        const client = fakeClient({ templates: [english, { _hid: "Content__pdf__pdfTemplate.6b0000000000000000000002", templateKey: "invoiceV010" }] });

        const result = await createDefaultTemplates(client, VERSION, GERMAN_TEMPLATES);

        expect(keysOf(client.created)).toEqual(["invoiceDeV010"]);
        expect(keysOf(client.created)[0]).toMatch(/^[a-zA-Z0-9]{1,32}$/);
        expect(client.created[0]?.content.templateActive).toBe(false);
        expect(client.created[0]?.content.templateName).toBe("Invoice (German) (0.1.0)");
        expect(result.created).toEqual([expect.objectContaining({ key: "invoiceDeV010", active: false })]);
        expect(result.message).toContain("\"invoice\"");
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

    it("registers the task with a confirmation dialog that says nothing is changed", () => {
        const host = fakeHost();

        registerCreateDefaultTemplatesTask(host, fakeClient(), VERSION);

        expect(host.registered.configuration).toEqual(expect.objectContaining({
            name: "createDefaultPdfTemplate",
            title: "Create default PDF template",
            path: "/tasks/create-default-pdf-template",
            confirmDialogTitle: expect.any(String),
            confirmDialogButtonText: "Create",
            confirmDialogText: expect.stringContaining("never"),
        }));
        expect(host.registered.configuration?.confirmDialogText).toContain("\"invoice\"");
        expect(host.registered.configuration?.confirmDialogText).toContain("invoiceV010");
    });

    it("answers the start with the result and the status with the last run", async () => {
        const host = fakeHost();
        const client = fakeClient();
        registerCreateDefaultTemplatesTask(host, client, VERSION);

        expect(await host.registered.status?.()).toEqual({ done: true, data: null });
        const started = await host.registered.start?.();

        expect(started?.done).toBe(true);
        expect(started?.data?.created.map((entry) => entry.key)).toEqual(["invoice"]);
        expect(await host.registered.status?.()).toEqual(started);
    });

    it("lets a second start join the run in flight instead of creating twice", async () => {
        const host = fakeHost();
        const client = fakeClient();
        registerCreateDefaultTemplatesTask(host, client, VERSION);

        const [first, second] = await Promise.all([host.registered.start?.(), host.registered.start?.()]);

        expect(keysOf(client.created)).toEqual(["invoice"]);
        expect(second).toEqual(first);
    });

    it("creates the versioned copy on a later start, after the first run made the template", async () => {
        const host = fakeHost();
        const client = fakeClient();
        registerCreateDefaultTemplatesTask(host, client, VERSION);

        await host.registered.start?.();
        const again = await host.registered.start?.();

        expect(keysOf(client.created)).toEqual(["invoice", "invoiceV010"]);
        expect(again?.data?.created).toEqual([expect.objectContaining({ key: "invoiceV010", active: false })]);
    });
});

describe("registerCreateGermanTemplatesTask", () => {

    type Handler = () => Promise<IAppTaskResponse<IDefaultTemplatesResult | null>>;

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

    it("registers its own task next to the default one, with a confirmation dialog that names the German versioned key", () => {
        const host = fakeHost();

        registerCreateGermanTemplatesTask(host, fakeClient(), VERSION);

        expect(host.registered.configuration).toEqual(expect.objectContaining({
            name: "createGermanPdfTemplate",
            title: "Create German PDF template",
            path: "/tasks/create-german-pdf-template",
            confirmDialogTitle: expect.any(String),
            confirmDialogButtonText: "Create",
            confirmDialogText: expect.stringContaining("German"),
        }));
        expect(host.registered.configuration?.confirmDialogText).toContain("never");
        expect(host.registered.configuration?.confirmDialogText).toContain("\"invoice\"");
        expect(host.registered.configuration?.confirmDialogText).toContain("invoiceDeV010");
    });

    it("creates the German template on start and answers the status with the last run", async () => {
        const host = fakeHost();
        const client = fakeClient();
        registerCreateGermanTemplatesTask(host, client, VERSION);

        expect(await host.registered.status?.()).toEqual({ done: true, data: null });
        const started = await host.registered.start?.();

        expect(keysOf(client.created)).toEqual(["invoice"]);
        expect(client.created[0]?.content.templateName).toBe("Invoice (German)");
        expect(await host.registered.status?.()).toEqual(started);
    });
});
