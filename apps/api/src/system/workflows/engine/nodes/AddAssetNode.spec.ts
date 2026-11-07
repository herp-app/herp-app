import type { IAppFileReference, IWorkflowNode } from "herp-types";
import type { INodeExecuteArgs } from "../NodeType.js";
import type { JobContext } from "../JobContext.js";
import type Workflow from "../../Workflow.js";
import type User from "../../../user/User.js";
import { Readable } from "node:stream";
import { jest } from "@jest/globals";
import Axios from "axios";
import AppService from "../../../apps/AppService.js";
import AssetResolver from "../../../../resolvers/AssetResolver.js";
import ContentResolver from "../../../../resolvers/ContentResolver.js";
import ContentService from "../../../content/ContentService.js";
import BlobService from "../../../blobs/BlobService.js";
import WorkflowTaskService from "../../tasks/WorkflowTaskService.js";
import { AddAssetNode } from "./AddAssetNode.js";

/**
 * @file Unit tests of the Add asset node. The mixed `file` input is the contract worth pinning:
 * one input, four shapes (app file, task file, inline payload, asset hid) or a list of them, and
 * the bytes must never be expected inside the job context. And the target: a field by the
 * record's key or a path into a document or dynamic document, resolved before anything is
 * stored — a path that leads nowhere fails instead of reporting an attachment the core dropped.
 */
describe("AddAssetNode", () => {

    const ASSET_HID = "Content__system__assets.66c0a4e2f1d3b40012a4b901";

    /** The dynamic schema the variant's product hands its specification values. */
    const prepareSpecification = jest.fn(async () => ({
        schema: {
            breite: { fieldType: "measure", name: "breite" },
            produktionsdateien: { fieldType: "multiple", name: "produktionsdateien", items: { fieldType: "asset", name: "produktionsdatei" } },
        },
    }));

    /** The fields of the records these tests attach to, as the content schema holds them. */
    function definition(value: Record<string, unknown>) {
        return { getDefinition: () => value };
    }

    beforeEach(() => {
        jest.spyOn(ContentService.getInstance(), "getContentSchemaByName").mockReturnValue({
            fields: {
                documents: definition({ name: "documents", fieldType: "multiple", items: { fieldType: "asset" } }),
                offerPdf: definition({ name: "offerPdf", fieldType: "asset" }),
                title: definition({ name: "title", fieldType: "string" }),
                details: definition({
                    name: "details", fieldType: "document",
                    fields: { note: { fieldType: "string" }, files: { fieldType: "multiple", items: { fieldType: "asset" } } },
                }),
                specificationValues: { ...definition({ name: "variantSpecificationValues", fieldType: "dynamicDocumentValues" }), prepare: prepareSpecification },
            },
        } as never);
    });

    afterEach(() => {
        jest.restoreAllMocks();
        prepareSpecification.mockClear();
    });

    function executeArgs(overrides: {
        config?: Record<string, unknown>;
        inputs?: Record<string, unknown>;
    } = {}): INodeExecuteArgs {
        const node: IWorkflowNode = { id: "asset1", nodeType: "workflow/data/addAsset" };
        return {
            workflow: { name: "assetspec" } as unknown as Workflow,
            node,
            config: { assetType: "AssetType.1", ...overrides.config },
            inputs: overrides.inputs ?? {},
            context: { data: { trigger: { tenant: "Content__system__tenants.5" } } } as unknown as JobContext,
            jobId: "job-1",
            user: {} as unknown as User,
            resuming: false,
            subgraph: { runIteration: async () => undefined },
            log: () => undefined,
        };
    }

    function appFile(overrides: Partial<IAppFileReference> = {}): IAppFileReference {
        return {
            kind: "appFile",
            app: "pdf.herp.app",
            path: "/files/abc",
            token: "t".repeat(64),
            filename: "offer.pdf",
            contentType: "application/pdf",
            ...overrides,
        };
    }

    /** An upload that records what it was handed and yields an asset record. */
    function mockUpload() {
        return jest.spyOn(AssetResolver.getInstance(), "upload")
            .mockImplementation(async () => ({ _hid: ASSET_HID, filename: "offer.pdf" }) as never);
    }

    function mockApps(installed: boolean = true) {
        jest.spyOn(AppService.getInstance(), "allApps", "get").mockReturnValue([
            { name: "pdf.herp.app", host: "pdf-app", port: 6100, installed },
        ] as never);
    }

    it("uploads an inline base64 payload under the job's identity", async () => {
        const upload = mockUpload();

        const outcome = await new AddAssetNode().execute(executeArgs({
            inputs: {
                file: { kind: "inlineFile", filename: "positions.csv", data: Buffer.from("a;b").toString("base64") },
            },
        }));

        expect(outcome.outputs).toEqual({ assetHid: ASSET_HID, assetHids: [ASSET_HID], filename: "positions.csv", asset: expect.anything(), versioned: false });
        const args = upload.mock.calls[0]?.[0] as { filename: string; mimeType: string; tenant?: string; data: Readable };
        expect(args.filename).toBe("positions.csv");
        expect(args.mimeType).toBe("application/octet-stream");
        expect(args.tenant).toBe("Content__system__tenants.5");
    });

    it("takes the content type out of a data URI and the filename override", async () => {
        const upload = mockUpload();

        await new AddAssetNode().execute(executeArgs({
            inputs: {
                file: { kind: "inlineFile", filename: "ignored.pdf", data: `data:application/pdf;base64,${Buffer.from("%PDF").toString("base64")}` },
                filename: "Offer A-1.pdf",
            },
        }));

        const args = upload.mock.calls[0]?.[0] as { filename: string; mimeType: string };
        expect(args).toEqual(expect.objectContaining({ filename: "Offer A-1.pdf", mimeType: "application/pdf" }));
    });

    it("fetches a parked app file with its token instead of expecting bytes in the context", async () => {
        mockApps();
        const upload = mockUpload();
        const get = jest.spyOn(Axios, "get")
            .mockResolvedValue({ data: Readable.from(Buffer.from("%PDF")), headers: {} } as never);

        await new AddAssetNode().execute(executeArgs({ inputs: { file: appFile() } }));

        expect(get).toHaveBeenCalledWith("http://pdf-app:6100/files/abc", expect.objectContaining({
            responseType: "stream",
            headers: { "x-herp-file-token": "t".repeat(64) },
        }));
        const args = upload.mock.calls[0]?.[0] as { filename: string; mimeType: string };
        expect(args).toEqual(expect.objectContaining({ filename: "offer.pdf", mimeType: "application/pdf" }));
    });

    it("refuses an app that is not installed — the registry is the only address source", async () => {
        mockApps(false);
        mockUpload();

        await expect(new AddAssetNode().execute(executeArgs({ inputs: { file: appFile() } })))
            .rejects.toThrow(/cannot reach app "pdf.herp.app"/);
    });

    it("tells a file the app lost apart from an expired one", async () => {
        mockApps();
        mockUpload();
        jest.spyOn(Axios, "get").mockRejectedValue(Object.assign(new Error("Request failed"), {
            isAxiosError: true,
            response: { status: 404 },
        }) as never);

        await expect(new AddAssetNode().execute(executeArgs({
            inputs: { file: appFile({ expiresAt: new Date(Date.now() + 60_000).toISOString() }) },
        }))).rejects.toThrow(/does not know the file \/files\/abc .* restarted since, or does not serve its file route/);
    });

    it("names an expired park as the actionable cause", async () => {
        mockApps();
        mockUpload();
        jest.spyOn(Axios, "get").mockRejectedValue(Object.assign(new Error("Request failed"), {
            isAxiosError: true,
            response: { status: 404 },
        }) as never);

        await expect(new AddAssetNode().execute(executeArgs({
            inputs: { file: appFile({ expiresAt: "2026-09-18T10:00:00.000Z" }) },
        }))).rejects.toThrow(/no longer available \(parked until 2026-09-18T10:00:00.000Z\)/);
    });

    it("links an existing asset hid without uploading", async () => {
        const upload = mockUpload();

        const outcome = await new AddAssetNode().execute(executeArgs({ inputs: { file: ASSET_HID } }));

        expect(upload).not.toHaveBeenCalled();
        expect(outcome.outputs).toEqual({ assetHid: ASSET_HID, assetHids: [ASSET_HID], filename: "", versioned: false });
    });

    it("appends to a multiple field, keeping hids of populated entries", async () => {
        mockUpload();
        const existing = "Content__system__assets.66c0a4e2f1d3b40012a4b900";
        jest.spyOn(ContentResolver.getInstance(), "getContentById")
            .mockResolvedValue({ _hid: "Content__om__inquiry.7", documents: [{ _hid: existing }] } as never);
        const update = jest.spyOn(ContentResolver.getInstance(), "updateContent")
            .mockResolvedValue({ _hid: "Content__om__inquiry.7" } as never);

        await new AddAssetNode().execute(executeArgs({
            config: { bundle: "ordermanagement", entity: "inquiry", field: "documents" },
            inputs: { file: ASSET_HID, id: "Content__om__inquiry.7" },
        }));

        expect(update).toHaveBeenCalledWith(expect.objectContaining({
            bundle: "ordermanagement",
            entity: "inquiry",
            id: "Content__om__inquiry.7",
            content: { documents: [existing, ASSET_HID] },
        }));
    });

    it("replaces the field's value in replace mode without reading it first", async () => {
        mockUpload();
        const read = jest.spyOn(ContentResolver.getInstance(), "getContentById");
        const update = jest.spyOn(ContentResolver.getInstance(), "updateContent")
            .mockResolvedValue({ _hid: "Content__om__inquiry.7" } as never);

        await new AddAssetNode().execute(executeArgs({
            config: { bundle: "ordermanagement", entity: "inquiry", field: "offerPdf", mode: "replace" },
            inputs: { file: ASSET_HID, id: "Content__om__inquiry.7" },
        }));

        expect(read).not.toHaveBeenCalled();
        expect(update).toHaveBeenCalledWith(expect.objectContaining({ content: { offerPdf: ASSET_HID } }));
    });

    describe("target paths", () => {
        const VARIANT = "Content__masterdata__productVariant.7";
        const existing = "Content__system__assets.66c0a4e2f1d3b40012a4b900";
        const config = { bundle: "masterdata", entity: "productVariant" };

        it("appends to an asset list inside a dynamic document field and keeps its other values", async () => {
            mockUpload();
            const record = {
                _hid: VARIANT,
                product: "Content__masterdata__product.1",
                specificationValues: { breite: { amount: 160, unit: "mm" }, produktionsdateien: [existing] },
            };
            jest.spyOn(ContentResolver.getInstance(), "getContentById").mockResolvedValue(record as never);
            const update = jest.spyOn(ContentResolver.getInstance(), "updateContent").mockResolvedValue({ _hid: VARIANT } as never);

            await new AddAssetNode().execute(executeArgs({
                config: { ...config, field: "specificationValues.produktionsdateien" },
                inputs: { file: ASSET_HID, id: VARIANT },
            }));

            // The dynamic schema is the one of THIS record's source.
            expect(prepareSpecification).toHaveBeenCalledWith(expect.objectContaining({ values: record }));
            expect(update).toHaveBeenCalledWith(expect.objectContaining({
                id: VARIANT,
                content: { specificationValues: { breite: { amount: 160, unit: "mm" }, produktionsdateien: [existing, ASSET_HID] } },
            }));
        });

        it("writes into a document field's asset list, creating the list", async () => {
            mockUpload();
            jest.spyOn(ContentResolver.getInstance(), "getContentById").mockResolvedValue({ _hid: VARIANT, details: { note: "x" } } as never);
            const update = jest.spyOn(ContentResolver.getInstance(), "updateContent").mockResolvedValue({ _hid: VARIANT } as never);

            await new AddAssetNode().execute(executeArgs({
                config: { ...config, field: "details.files" },
                inputs: { file: ASSET_HID, id: VARIANT },
            }));

            expect(update).toHaveBeenCalledWith(expect.objectContaining({ content: { details: { note: "x", files: [ASSET_HID] } } }));
        });

        it("names the record's key when the path uses the field's name, before storing anything", async () => {
            const upload = mockUpload();
            const update = jest.spyOn(ContentResolver.getInstance(), "updateContent");

            await expect(new AddAssetNode().execute(executeArgs({
                config: { ...config, field: "variantSpecificationValues.produktionsdateien" },
                inputs: { file: { kind: "inlineFile", filename: "a.pdf", data: "JVBERg==" }, id: VARIANT },
            }))).rejects.toThrow('write "specificationValues.produktionsdateien"');
            expect(upload).not.toHaveBeenCalled();
            expect(update).not.toHaveBeenCalled();
        });

        it("fails a path the dynamic schema does not have and lists what is there", async () => {
            const upload = mockUpload();
            jest.spyOn(ContentResolver.getInstance(), "getContentById").mockResolvedValue({ _hid: VARIANT, specificationValues: {} } as never);

            await expect(new AddAssetNode().execute(executeArgs({
                config: { ...config, field: "specificationValues.druckdaten" },
                inputs: { file: ASSET_HID, id: VARIANT },
            }))).rejects.toThrow(/has no field "druckdaten"\. It has "breite", "produktionsdateien"/);
            expect(upload).not.toHaveBeenCalled();
        });

        it("refuses a target that is no asset field", async () => {
            await expect(new AddAssetNode().execute(executeArgs({
                config: { ...config, field: "title" },
                inputs: { file: ASSET_HID, id: VARIANT },
            }))).rejects.toThrow(/is a string field/);
        });

        it("refuses a path through a field that is no document", async () => {
            await expect(new AddAssetNode().execute(executeArgs({
                config: { ...config, field: "title.files" },
                inputs: { file: ASSET_HID, id: VARIANT },
            }))).rejects.toThrow(/"title" is a string field — a path goes only into document fields/);
        });

        it("refuses several files for a single asset field before storing any", async () => {
            const upload = mockUpload();
            const inline = (filename: string) => ({ kind: "inlineFile", filename, data: "JVBERg==" });

            await expect(new AddAssetNode().execute(executeArgs({
                config: { ...config, field: "offerPdf" },
                inputs: { file: [inline("a.pdf"), inline("b.pdf")], id: VARIANT },
            }))).rejects.toThrow(/holds one asset — 2 files cannot go into it/);
            expect(upload).not.toHaveBeenCalled();
        });

        it("names a record that is not there when the path needs its schema", async () => {
            jest.spyOn(ContentResolver.getInstance(), "getContentById").mockResolvedValue(undefined as never);

            await expect(new AddAssetNode().execute(executeArgs({
                config: { ...config, field: "specificationValues.produktionsdateien" },
                inputs: { file: ASSET_HID, id: VARIANT },
            }))).rejects.toThrow(/the record to attach to was not found/);
        });
    });

    describe("version mode", () => {

        const OFFER = "Content__system__assets.66c0a4e2f1d3b40012a4b9aa";
        const inline = { kind: "inlineFile", filename: "Angebot A-1.pdf", data: Buffer.from("%PDF new").toString("base64") };
        const config = { bundle: "ordermanagement", entity: "inquiry", field: "documents", mode: "version" };

        it("replaces the file of the same-named asset instead of adding another", async () => {
            const upload = mockUpload();
            // As stored: the field holds asset HIDS, populating does not resolve them.
            jest.spyOn(ContentResolver.getInstance(), "getContentById").mockResolvedValue({
                _hid: "Content__om__inquiry.7",
                documents: ["Content__system__assets.other", OFFER],
            } as never);
            const lookup = jest.spyOn(AssetResolver.getInstance(), "getById").mockImplementation(async ({ id }) => (
                { _hid: id, filename: id === OFFER ? "Angebot A-1.pdf" : "Drawing.pdf" }
            ) as never);
            const replace = jest.spyOn(AssetResolver.getInstance(), "replaceBytes")
                .mockResolvedValue({ _hid: OFFER } as never);
            const update = jest.spyOn(ContentResolver.getInstance(), "updateContent");

            const outcome = await new AddAssetNode().execute(executeArgs({
                config,
                inputs: { file: inline, id: "Content__om__inquiry.7" },
            }));

            // Each held asset is read for its filename, under the job's identity.
            expect(lookup).toHaveBeenCalledWith(expect.objectContaining({ id: OFFER, tenant: "Content__system__tenants.5" }));
            expect(replace).toHaveBeenCalledWith(expect.objectContaining({
                id: OFFER,
                filename: "Angebot A-1.pdf",
                tenant: "Content__system__tenants.5",
            }));
            expect(upload).not.toHaveBeenCalled();
            // The field already points at the asset — nothing to write.
            expect(update).not.toHaveBeenCalled();
            expect(outcome.outputs).toEqual(expect.objectContaining({ assetHid: OFFER, versioned: true }));
        });

        it("appends a new asset when no file of that name is there yet", async () => {
            mockUpload();
            jest.spyOn(ContentResolver.getInstance(), "getContentById").mockResolvedValue({
                _hid: "Content__om__inquiry.7",
                documents: ["Content__system__assets.other"],
            } as never);
            jest.spyOn(AssetResolver.getInstance(), "getById")
                .mockResolvedValue({ _hid: "Content__system__assets.other", filename: "Drawing.pdf" } as never);
            const replace = jest.spyOn(AssetResolver.getInstance(), "replaceBytes");
            const update = jest.spyOn(ContentResolver.getInstance(), "updateContent")
                .mockResolvedValue({ _hid: "Content__om__inquiry.7" } as never);

            const outcome = await new AddAssetNode().execute(executeArgs({
                config,
                inputs: { file: inline, id: "Content__om__inquiry.7" },
            }));

            expect(replace).not.toHaveBeenCalled();
            expect(update).toHaveBeenCalledWith(expect.objectContaining({
                content: { documents: ["Content__system__assets.other", ASSET_HID] },
            }));
            expect(outcome.outputs).toEqual(expect.objectContaining({ assetHid: ASSET_HID, versioned: false }));
        });

        it("skips an asset the job may not read instead of failing", async () => {
            mockUpload();
            jest.spyOn(ContentResolver.getInstance(), "getContentById").mockResolvedValue({
                _hid: "Content__om__inquiry.7",
                documents: ["Content__system__assets.foreign"],
            } as never);
            jest.spyOn(AssetResolver.getInstance(), "getById").mockRejectedValue(new Error("permission") as never);
            jest.spyOn(ContentResolver.getInstance(), "updateContent").mockResolvedValue({ _hid: "Content__om__inquiry.7" } as never);

            const outcome = await new AddAssetNode().execute(executeArgs({
                config,
                inputs: { file: inline, id: "Content__om__inquiry.7" },
            }));

            expect(outcome.outputs).toEqual(expect.objectContaining({ versioned: false }));
        });

        it("is refused at save time without a target field", () => {
            const node: IWorkflowNode = {
                id: "asset1",
                nodeType: "workflow/data/addAsset",
                config: { assetType: "AssetType.1", mode: "version" },
            };
            expect(() => new AddAssetNode().validateConfig(node, { name: "assetspec", nodes: [node] } as unknown as Workflow))
                .toThrow(/versions files but has no target field/);
        });
    });

    it("fails a refused attach instead of reporting success", async () => {
        mockUpload();
        jest.spyOn(ContentResolver.getInstance(), "getContentById").mockResolvedValue({} as never);
        jest.spyOn(ContentResolver.getInstance(), "updateContent").mockResolvedValue(undefined as never);

        await expect(new AddAssetNode().execute(executeArgs({
            config: { bundle: "ordermanagement", entity: "inquiry", field: "documents" },
            inputs: { file: ASSET_HID, id: "Content__om__inquiry.7" },
        }))).rejects.toThrow(/was refused/);
    });

    describe("file lists", () => {
        const SECOND_HID = "Content__system__assets.66c0a4e2f1d3b40012a4b902";

        function inline(filename: string) {
            return { kind: "inlineFile", filename, data: Buffer.from(filename).toString("base64") };
        }

        it("stores every file of a list as its own asset and attaches them in one write", async () => {
            const upload = jest.spyOn(AssetResolver.getInstance(), "upload")
                .mockImplementationOnce(async () => ({ _hid: ASSET_HID }) as never)
                .mockImplementationOnce(async () => ({ _hid: SECOND_HID }) as never);
            jest.spyOn(ContentResolver.getInstance(), "getContentById")
                .mockResolvedValue({ _hid: "Content__om__inquiry.7", documents: [] } as never);
            const update = jest.spyOn(ContentResolver.getInstance(), "updateContent")
                .mockResolvedValue({ _hid: "Content__om__inquiry.7" } as never);

            const outcome = await new AddAssetNode().execute(executeArgs({
                config: { bundle: "ordermanagement", entity: "inquiry", field: "documents" },
                inputs: { file: [inline("a.jpg"), inline("b.jpg")], filename: "ignored.jpg", id: "Content__om__inquiry.7" },
            }));

            expect(upload).toHaveBeenCalledTimes(2);
            expect((upload.mock.calls[1]?.[0] as { filename: string }).filename).toBe("b.jpg");
            expect(update).toHaveBeenCalledTimes(1);
            expect(update).toHaveBeenCalledWith(expect.objectContaining({ content: { documents: [ASSET_HID, SECOND_HID] } }));
            expect(outcome.outputs).toEqual(expect.objectContaining({ assetHid: ASSET_HID, assetHids: [ASSET_HID, SECOND_HID], filename: "a.jpg" }));
        });

        it("replaces a field with the list of new assets", async () => {
            jest.spyOn(AssetResolver.getInstance(), "upload")
                .mockImplementationOnce(async () => ({ _hid: ASSET_HID }) as never)
                .mockImplementationOnce(async () => ({ _hid: SECOND_HID }) as never);
            const update = jest.spyOn(ContentResolver.getInstance(), "updateContent")
                .mockResolvedValue({ _hid: "Content__om__inquiry.7" } as never);

            await new AddAssetNode().execute(executeArgs({
                config: { bundle: "ordermanagement", entity: "inquiry", field: "documents", mode: "replace" },
                inputs: { file: [inline("a.jpg"), inline("b.jpg")], id: "Content__om__inquiry.7" },
            }));

            expect(update).toHaveBeenCalledWith(expect.objectContaining({ content: { documents: [ASSET_HID, SECOND_HID] } }));
        });

        it("stores nothing and attaches nothing for an empty list", async () => {
            const upload = mockUpload();
            const update = jest.spyOn(ContentResolver.getInstance(), "updateContent");

            const outcome = await new AddAssetNode().execute(executeArgs({
                config: { bundle: "ordermanagement", entity: "inquiry", field: "documents" },
                inputs: { file: [], id: "Content__om__inquiry.7" },
            }));

            expect(upload).not.toHaveBeenCalled();
            expect(update).not.toHaveBeenCalled();
            expect(outcome.outputs).toEqual({ assetHids: [], versioned: false });
        });
    });

    describe("task files", () => {
        const TASK_HID = "Content__system__workflowTasks.66c0a4e2f1d3b40012a4b9aa";
        const taskFile = { kind: "taskFile", task: TASK_HID, file: "f1", filename: "photo.jpg", contentType: "image/jpeg" };

        function mockTask(jobId: string, parked: boolean = true) {
            jest.spyOn(WorkflowTaskService.getInstance(), "getById").mockResolvedValue({
                _hid: TASK_HID,
                jobId,
                parkedFiles: parked
                    ? { f1: { key: "k".repeat(64), filename: "IMG_0001.jpg", contentType: "image/jpeg", size: 3, uploadedBy: "Content__system__users.1", at: "2026-10-26T10:00:00.000Z" } }
                    : undefined,
            } as never);
        }

        it("reads a file parked at a task of the same job from the blob store", async () => {
            mockTask("job-1");
            const read = jest.spyOn(BlobService.getInstance(), "getStream").mockResolvedValue(Readable.from(["abc"]));
            const upload = mockUpload();

            await new AddAssetNode().execute(executeArgs({ inputs: { file: taskFile } }));

            expect(read).toHaveBeenCalledWith("k".repeat(64));
            const args = upload.mock.calls[0]?.[0] as { filename: string; mimeType: string };
            expect(args.filename).toBe("IMG_0001.jpg");
            expect(args.mimeType).toBe("image/jpeg");
        });

        it("refuses a task file of another job", async () => {
            mockTask("job-2");
            const upload = mockUpload();

            await expect(new AddAssetNode().execute(executeArgs({ inputs: { file: taskFile } })))
                .rejects.toThrow("belongs to a task of another workflow run");
            expect(upload).not.toHaveBeenCalled();
        });

        it("names a file that is no longer parked", async () => {
            mockTask("job-1", false);

            await expect(new AddAssetNode().execute(executeArgs({ inputs: { file: taskFile } })))
                .rejects.toThrow("no longer parked");
        });
    });

    it("rejects a file input of no known shape", async () => {
        await expect(new AddAssetNode().execute(executeArgs({ inputs: { file: { some: "object" } } })))
            .rejects.toThrow(/requires a `file` input/);
    });

    it("rejects a target field without its entity binding at save time", () => {
        const node: IWorkflowNode = {
            id: "asset1",
            nodeType: "workflow/data/addAsset",
            config: { assetType: "AssetType.1", field: "documents" },
        };
        expect(() => new AddAssetNode().validateConfig(node, { name: "assetspec", nodes: [node] } as unknown as Workflow))
            .toThrow(/no bundle\/entity binding/);
    });
});
