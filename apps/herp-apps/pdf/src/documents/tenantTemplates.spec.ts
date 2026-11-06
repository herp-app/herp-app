import { describe, expect, it } from "@jest/globals";
import { PDFDocument, rgb } from "pdf-lib";
import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { IDocumentSource } from "./documentService.js";
import type { IPdfTemplate } from "../template/types.js";
import { DocumentService, missingSources } from "./documentService.js";
import { HerpDocumentSource } from "./herpSource.js";
import { currentTenant, runInTenant } from "herp-connect";

/**
 * @file Specs of templates per tenant — one workflow, many tenants: the
 * template is chosen by KEY and read in the job's tenant (falling back to the
 * default tenant's), and what it is printed on comes from that tenant's
 * stationery.
 */
describe("templates per tenant", () => {

    /** A content client answering per tenant, recording what it was asked. */
    function client(records: Record<string, Array<Record<string, unknown>>>) {
        const reads: Array<{ entity: string; tenant?: string | null; filter?: string }> = [];
        const list = async <T extends IValues>(_bundle: string, entity: string, params?: RestApiQueryString, options?: { tenant?: string | null }): Promise<IListResponse<T>> => {
            reads.push({ entity, tenant: options?.tenant, filter: params?.filter });
            // Resolved like herp-connect: a named tenant, `null` for the default one, else the tenant
            // of the work in progress.
            const tenant = options?.tenant === null ? undefined : options?.tenant ?? currentTenant();
            const key = `${entity}@${tenant ?? "default"}`;
            const data = (records[key] ?? []) as unknown as T[];
            return { data, length: data.length };
        };
        return {
            reads,
            content: {
                getRaw: async <T extends IValues>(id: string) => ({ _hid: id, templateDocument: '{"blocks":[]}' }) as unknown as T,
                listRaw: list,
            },
        };
    }

    const binary = { getBinary: async () => ({ data: Buffer.from("PDF"), contentType: "application/pdf" }) };
    const document = (text: string) => JSON.stringify({ blocks: [{ type: "text", value: text }] });

    it("reads the key in the job's tenant", async () => {
        const { content, reads } = client({
            "pdfTemplate@Tenant.2": [{ _hid: "T.2", templateDocument: document("Zweiter Mandant") }],
            "pdfTemplate@default": [{ _hid: "T.1", templateDocument: document("Standard") }],
        });

        const template = await new HerpDocumentSource(content, binary).template({ key: "offer" }, "Tenant.2");

        expect(JSON.stringify(template)).toContain("Zweiter Mandant");
        expect(reads[0]).toEqual(expect.objectContaining({ entity: "pdfTemplate", tenant: "Tenant.2" }));
        expect(reads[0]?.filter).toContain("offer");
        // The tenant had one, so the shared template was never read.
        expect(reads).toHaveLength(1);
    });

    it("falls back to the default tenant's template", async () => {
        const { content, reads } = client({
            "pdfTemplate@default": [{ _hid: "T.1", templateDocument: document("Standard") }],
        });

        const template = await new HerpDocumentSource(content, binary).template({ key: "offer" }, "Tenant.9");

        expect(JSON.stringify(template)).toContain("Standard");
        // The shared template is asked for in the default tenant explicitly.
        expect(reads.map((read) => read.tenant)).toEqual(["Tenant.9", null]);
    });

    it("falls back to the default tenant's template inside a node running in the job's tenant", async () => {
        const { content, reads } = client({
            "pdfTemplate@default": [{ _hid: "T.1", templateDocument: document("Standard") }],
        });

        // The SDK runs a node's handler in the job's tenant; a call naming none goes there.
        const template = await runInTenant("Tenant.9", () => new HerpDocumentSource(content, binary).template({ key: "offer" }));

        expect(JSON.stringify(template)).toContain("Standard");
        expect(reads.map((read) => read.tenant)).toEqual([undefined, null]);
    });

    it("reads the assets of a shared template in the default tenant, where they were uploaded", async () => {
        const { content } = client({});
        const reads: Array<string | null | undefined> = [];
        // Like the core: the logo lives in the default tenant and no other tenant reads it.
        const binary = {
            getBinary: async (_path: string, options?: { tenant?: string | null }) => {
                const tenant = options?.tenant === null ? undefined : options?.tenant ?? currentTenant();
                reads.push(options?.tenant);
                if (tenant) throw new Error("500");
                return { data: Buffer.from("PNG"), contentType: "image/png" };
            },
        };

        const asset = await runInTenant("Tenant.9", () => new HerpDocumentSource(content, binary).asset("Content__system__assets.logo", false));

        expect(asset?.contentType).toBe("image/png");
        expect(reads).toEqual([undefined, null]);
    });

    it("says which key is missing instead of rendering nothing", async () => {
        const { content } = client({});

        await expect(new HerpDocumentSource(content, binary).template({ key: "orderConfirmation" }, "Tenant.9"))
            .rejects.toThrow(/No active template templateKey "orderConfirmation" in this tenant/);
    });

    it("reads a stationery of the tenant, upload and designed page apart", async () => {
        const { content } = client({
            "pdfStationery@Tenant.2": [{
                _hid: "S.2",
                stationeryLetterheadFirst: "Content__system__assets.first",
                stationeryFollowingDocument: document("Folgeseite"),
            }],
        });

        const stationery = await new HerpDocumentSource(content, binary).stationery("default", "Tenant.2");

        expect(stationery?.first).toEqual({ asset: "Content__system__assets.first" });
        expect(JSON.stringify(stationery?.following.document)).toContain("Folgeseite");
    });
});

describe("what a document is printed on", () => {

    /** Real pdf bytes — the letterhead merge parses what the renderer returns. */
    async function page(): Promise<Buffer> {
        const document = await PDFDocument.create();
        document.addPage([595, 842]).drawRectangle({ x: 5, y: 5, width: 5, height: 5, color: rgb(0, 0, 0) });
        return Buffer.from(await document.save());
    }

    function renderer() {
        const rendered: string[] = [];
        return {
            rendered,
            render: async (html: string) => { rendered.push(html); return page(); },
        };
    }

    function source(overrides: Partial<IDocumentSource>): IDocumentSource {
        return {
            template: async () => ({ blocks: [] }) as IPdfTemplate,
            stationery: async () => undefined,
            asset: async () => ({ data: await page(), contentType: "application/pdf" }),
            ...overrides,
        };
    }

    it("renders a designed stationery with the same renderer as the document", async () => {
        const tenants: Array<string | undefined> = [];
        const backend = renderer();
        const service = new DocumentService(source({
            template: async () => ({ page: { stationery: "default" }, blocks: [{ type: "text", value: "Angebot" }] }),
            stationery: async (key, tenant) => {
                tenants.push(tenant);
                return {
                    first: { document: { blocks: [{ type: "text", value: `Briefkopf ${key}` }] } },
                    following: {},
                };
            },
        }), backend);

        const pdf = await service.pdf({ template: { key: "offer" }, tenant: "Tenant.2" });

        // The document and its stationery both went through the renderer, and
        // the stationery was looked up in the job's tenant.
        expect(tenants).toEqual(["Tenant.2"]);
        expect(backend.rendered.some((html) => html.includes("Angebot"))).toBe(true);
        expect(backend.rendered.some((html) => html.includes("Briefkopf default"))).toBe(true);
        expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
    });

    it("prints on plain paper when the template names no stationery", async () => {
        let asked = false;
        const service = new DocumentService(source({
            template: async () => ({ blocks: [] }),
            stationery: async () => { asked = true; return undefined; },
        }), renderer());

        await service.pdf({ template: { key: "offer" } });

        // Nothing to print on, nothing to look up.
        expect(asked).toBe(false);
    });

    it("fails when the tenant has no stationery of that key", async () => {
        const service = new DocumentService(source({
            template: async () => ({ page: { stationery: "default" }, blocks: [] }),
            stationery: async () => undefined,
        }), renderer());

        await expect(service.pdf({ template: { key: "offer" }, tenant: "Tenant.9" }))
            .rejects.toThrow(/No active stationery "default" for this tenant/);
    });
});

describe("the template's data contract", () => {

    const template: IPdfTemplate = {
        data: {
            record: { label: "Anfrage", required: true },
            totals: { label: "Summen", node: "ordermanagement.herp.app/documentTotals", required: true },
            company: { label: "Firma", entity: "his/companyProfile" },
        },
        blocks: [],
    };

    it("names every required source that was not handed in", () => {
        expect(missingSources(template, { template: { key: "offer" } })).toEqual(["record", "totals"]);
        expect(missingSources(template, { template: { key: "offer" }, data: {}, scopes: { totals: {} } })).toEqual([]);
    });

    it("takes the always-available sources as given, and optional ones as optional", () => {
        expect(missingSources({ data: { currentUser: { required: true }, company: { entity: "his/companyProfile" } }, blocks: [] }, { template: {} }))
            .toEqual([]);
    });

    it("refuses to render a document without the data it is about", async () => {
        const service = new DocumentService({
            template: async () => template,
            stationery: async () => undefined,
            asset: async () => undefined,
        }, { render: async () => Buffer.from("PDF") });

        await expect(service.pdf({ template: { key: "offer" }, data: {} }))
            .rejects.toThrow(/The template needs data it was not handed: totals/);
    });
});
