import { describe, expect, it } from "@jest/globals";
import type { IAppFileReference, IAppNodeConfiguration, IAppNodeRequest } from "herp-types";
import type { HerpAppNode } from "herp-app";
import type { ICreatePdfHost, ICreatePdfInputs, ICreatePdfOutputs } from "./createPdfNode.js";
import { DocumentService } from "../documents/documentService.js";
import { readOverrides, registerCreatePdfNode, sanitizeFilename } from "./createPdfNode.js";

/**
 * The node's contract: parks the pdf instead of returning bytes, and fails
 * loudly — the engine's async channel has no way to report a failure, so this
 * node must stay synchronous.
 */
describe("createPdf node", () => {

    /** A host recording the declared endpoint and the parked files. */
    function host() {
        const parked: Array<{ size: number; filename: string }> = [];
        let handler: ((request: IAppNodeRequest) => Promise<unknown>) | undefined;
        let declared: IAppNodeConfiguration | undefined;

        const node = {
            onExecute: (callback: (request: unknown) => Promise<unknown>) => {
                handler = callback as (request: IAppNodeRequest) => Promise<unknown>;
            },
            acceptAsync: () => ({ async: true as const }),
            complete: async () => undefined,
        };

        const instance: ICreatePdfHost = {
            node: (configuration: IAppNodeConfiguration) => {
                declared = configuration;
                return node as unknown as HerpAppNode<ICreatePdfInputs, ICreatePdfOutputs, never>;
            },
            file: async (data, options) => {
                parked.push({ size: data.length, filename: options.filename });
                return {
                    kind: "appFile",
                    app: "pdf.herp.app",
                    path: "/files/abc",
                    token: "t".repeat(64),
                    filename: options.filename,
                    contentType: options.contentType,
                    size: data.length,
                } as IAppFileReference;
            },
        };

        return {
            instance,
            parked,
            get declared() { return declared; },
            execute: (request: Partial<IAppNodeRequest>) => handler?.({
                jobId: "job-1",
                nodeId: "n1",
                idempotencyKey: "job-1:n1",
                config: {},
                inputs: {},
                callback: { jobId: "job-1", token: "resume" },
                ...request,
            } as IAppNodeRequest),
        };
    }

    function documents(pdf: Buffer = Buffer.from("%PDF-1.7")): DocumentService {
        return new DocumentService(
            {
                template: async () => ({ blocks: [{ type: "text", value: "Offer" }] }),
                asset: async () => undefined,
            },
            { render: async () => pdf },
        );
    }

    it("declares a synchronous endpoint with a render budget above the engine default", () => {
        const app = host();

        registerCreatePdfNode(app.instance, documents());

        expect(app.declared).toEqual(expect.objectContaining({ name: "createPdf", timeout: 120_000 }));
        // The template is a reference to this app's own template entity.
        expect(app.declared?.configuration?.templateKey).toEqual(expect.objectContaining({ fieldType: "string" }));
        expect(app.declared?.configuration?.template).toEqual(expect.objectContaining({
            fieldType: "reference",
            reference: { type: "Content__pdf__pdfTemplate" },
        }));
    });

    it("parks the pdf and publishes the reference, not the bytes", async () => {
        const app = host();
        registerCreatePdfNode(app.instance, documents(Buffer.from("%PDF-1.7 offer")));

        const result = await app.execute({
            config: { templateKey: "offer" },
            inputs: { data: { number: "A-1" }, filename: "Offer A-2635593" },
        }) as { outputs: ICreatePdfOutputs };

        expect(app.parked).toEqual([{ size: 14, filename: "Offer A-2635593.pdf" }]);
        expect(result.outputs.pdf).toEqual(expect.objectContaining({ kind: "appFile", path: "/files/abc" }));
        expect(result.outputs).toEqual(expect.objectContaining({ filename: "Offer A-2635593.pdf", size: 14 }));
        expect(JSON.stringify(result.outputs)).not.toContain("%PDF");
    });

    it("falls back to a default filename", async () => {
        const app = host();
        registerCreatePdfNode(app.instance, documents());

        await app.execute({ config: { templateKey: "offer" }, inputs: {} });

        expect(app.parked[0]?.filename).toBe("document.pdf");
    });

    it("requires a template key or a pinned template", async () => {
        const app = host();
        registerCreatePdfNode(app.instance, documents());

        await expect(app.execute({ config: {}, inputs: {} }))
            .rejects.toThrow(/a template key \(or a pinned template\) is required/);
    });

    it("lets a render failure fail the node — the workflow must not carry on", async () => {
        const app = host();
        const broken = new DocumentService(
            { template: async () => ({ blocks: [] }), asset: async () => undefined },
            { render: async () => { throw new Error("Gotenberg answered HTTP 503"); } },
        );
        registerCreatePdfNode(app.instance, broken);

        await expect(app.execute({ config: { templateKey: "offer" }, inputs: {} }))
            .rejects.toThrow(/Gotenberg answered HTTP 503/);
    });
});

describe("readOverrides", () => {

    it("takes an object as it comes", () => {
        expect(readOverrides({ intro: "Hallo", "pos.1.notes": "Text" }))
            .toEqual({ intro: "Hallo", "pos.1.notes": "Text" });
    });

    it("parses the json a text widget stored", () => {
        expect(readOverrides('{"intro":"Hallo"}')).toEqual({ intro: "Hallo" });
    });

    it("ignores non-string values and unreadable input rather than failing a document", () => {
        expect(readOverrides({ intro: "Hallo", count: 3 })).toEqual({ intro: "Hallo" });
        expect(readOverrides("not json")).toEqual({});
        expect(readOverrides(undefined)).toEqual({});
        expect(readOverrides(["a"])).toEqual({});
    });
});

describe("sanitizeFilename", () => {

    it("keeps a readable name and adds the extension", () => {
        expect(sanitizeFilename("Angebot A-2635593")).toBe("Angebot A-2635593.pdf");
    });

    it("strips path and control characters", () => {
        expect(sanitizeFilename("../../etc/passwd")).toBe("....etcpasswd.pdf");
    });

    it("never yields an empty name", () => {
        expect(sanitizeFilename("   ")).toBe("document.pdf");
    });

    it("does not double the extension", () => {
        expect(sanitizeFilename("offer.PDF")).toBe("offer.PDF");
    });
});
