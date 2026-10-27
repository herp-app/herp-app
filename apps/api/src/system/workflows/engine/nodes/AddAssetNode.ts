import type { IValues } from "../../../fields/BaseCollection.js";
import type { IAppFileReference, IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { Readable } from "node:stream";
import Axios from "axios";
import { APP_FILE_TOKEN_HEADER, WORKFLOW_NODE_TYPES } from "herp-types";
import { decodeDataUri, isAppFileReference, isInlineFileReference, isTaskFileReference } from "herp-types/utils";
import { WorkflowNodeType } from "../NodeType.js";
import AppService from "../../../apps/AppService.js";
import BlobService from "../../../blobs/BlobService.js";
import WorkflowTaskService from "../../tasks/WorkflowTaskService.js";
import AssetResolver from "../../../../resolvers/AssetResolver.js";
import ContentResolver from "../../../../resolvers/ContentResolver.js";
import { bundleBindingField, entityBindingField, field } from "./nodeFields.js";
import { ambientTenant, optionalString, requiredString } from "./nodeInputs.js";
import { validateEntityBinding } from "./configValidation.js";

/**
 * @file Node type `workflow/data/addAsset`: stores files as assets under the job's identity and
 * optionally attaches them to a record's field. The `file` input takes one file or a list of
 * files (e.g. the photos of a Capture photo node).
 */

/** Asset records live in the system assets content collection. */
const ASSET_CONTENT_TYPE = "Content__system__assets";

const DEFAULT_CONTENT_TYPE = "application/octet-stream";

/** Fetching a parked app file must not hold a runner slot forever — the bytes
 *  sit on the app's disk, so this is a local-network read, not a render. */
const FETCH_TIMEOUT_MS = 60_000;

/** An already-stored asset: the node links instead of uploading. */
function isAssetHid(value: unknown): value is string {
    return typeof value === "string" && value.startsWith(`${ASSET_CONTENT_TYPE}.`);
}

/** One stored (or linked) file of the `file` input. */
interface IStoredFile {
    assetHid: string;
    filename: string;
    asset?: IValues;
    versioned: boolean;
}

/**
 * Puts FILES into assets and, optionally, onto a record's field — the
 * generic "a workflow produced a document" step. Apps therefore never need
 * asset write permissions of their own: an app node renders and publishes a
 * file reference, this node stores it under the job's identity.
 *
 * The `file` input is deliberately ONE mixed input instead of a variant
 * choice: authors bind `{{context(nodes:/render/pdf;)}}` and the node
 * branches on what arrives — a parked app file (bytes fetched from the app),
 * a file parked at a user task of this job (read from the blob store), an
 * inline base64 payload, or an existing asset hid (link only, no upload) —
 * or a list of those, each becoming its own asset, all attached in one
 * write.
 */
export class AddAssetNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.addAsset,
        group: "data",
        label: "Add asset",
        description: "Store a file as an asset and optionally attach it to a record's field",
        icon: "attach_file",
    };

    public override readonly summary = ["{config.field}"];

    public override readonly configurationSchema = {
        assetType: field("assetType", "reference", "Asset type", {
            reference: { type: "AssetType" },
            description: "Asset type the uploaded file is validated and stored against",
        }),
        bundle: bundleBindingField({
            optional: true,
            description: "Target record's bundle — leave empty to only create the asset",
        }),
        entity: entityBindingField({
            optional: true,
            description: "Target record's entity — leave empty to only create the asset",
        }),
        field: field("field", "string", "Target field", {
            optional: true,
            description: "Field name the asset is written to (an asset field, or a multiple of assets)",
        }),
        mode: field("mode", "enumeration", "Write mode", {
            optional: true,
            items: {
                append: "Append to the field's list",
                replace: "Replace the field's value",
                version: "New version of the same-named file",
            },
            description: "append (default): keep what the field holds and add the new assets. "
                + "A single-value field always replaces and takes one file only. "
                + "replace: the new assets become the field's value. "
                + "version: per file, when the field already holds an asset with the same filename, its file is "
                + "replaced and the old one kept as a version; otherwise the asset is appended",
        }),
    };

    public override readonly inputSchema = {
        // `unknown`, not a typed file field: the value is whatever the
        // producing node published — an app file reference, an inline
        // payload or an asset hid. The node's own guards are the contract.
        file: field("file", "unknown", "File", {
            description: "File reference of an app node or a user task (e.g. Capture photo), an inline {filename, data} "
                + "payload, an existing asset hid — or a list of those (each becomes its own asset)",
        }),
        filename: field("filename", "string", "Filename", {
            optional: true,
            description: "Overrides the filename the file reference carries (a single file only)",
        }),
        id: field("id", "string", "Target id", {
            optional: true,
            description: "Hid of the record the asset is attached to",
        }),
        meta: field("meta", "unknown", "Meta", {
            optional: true,
            description: "Asset meta values (validated against the asset type)",
        }),
    };

    public override readonly outputSchema = {
        assetHid: field("assetHid", "string", "Asset hid", {
            optional: true,
            description: "Hid of the (first) asset; absent for an empty file list",
        }),
        assetHids: field("assetHids", "multiple", "Asset hids", {
            description: "Hids of all stored or linked assets, in the order of the file input",
            items: field("hid", "string", "Asset hid"),
        }),
        filename: field("filename", "string", "Filename", { optional: true }),
        asset: field("asset", "unknown", "Asset record", { optional: true }),
        versioned: field("versioned", "boolean", "Stored as a new version", {
            description: "true when an existing same-named asset got the (first) new file as a version",
        }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        validateEntityBinding(workflow, node);
        const config = (node.config ?? {}) as { assetType?: unknown; field?: unknown; bundle?: unknown; entity?: unknown };
        if (typeof config.assetType !== "string" || config.assetType.length === 0) {
            throw new Error(`Workflow "${workflow.name}": node "${node.id}" requires an asset type`);
        }
        // A target field without its entity binding would resolve to nothing
        // at runtime — the author means to attach, so say so at save time.
        const hasField = typeof config.field === "string" && config.field.length > 0;
        const hasBinding = typeof config.bundle === "string" && config.bundle.length > 0
            && typeof config.entity === "string" && config.entity.length > 0;
        if (hasField && !hasBinding) {
            throw new Error(`Workflow "${workflow.name}": node "${node.id}" has a target field but no bundle/entity binding`);
        }
        // Versioning looks the file up IN the target field — without one there
        // is nothing to version against.
        if ((node.config as { mode?: unknown } | undefined)?.mode === "version" && !hasField) {
            throw new Error(`Workflow "${workflow.name}": node "${node.id}" versions files but has no target field`);
        }
    }

    public async execute({ config, inputs, context, user, log, jobId }: INodeExecuteArgs): Promise<INodeOutcome> {
        const { assetType, bundle, entity, field: targetField, mode } = config as {
            assetType?: unknown; bundle?: unknown; entity?: unknown; field?: unknown; mode?: unknown;
        };
        const fileInput = inputs.file;
        const files: unknown[] = Array.isArray(fileInput) ? fileInput : [fileInput];
        // The override names ONE file; a list keeps the names its references carry.
        const filenameOverride = files.length === 1 ? optionalString("Add asset node", inputs, "filename") : undefined;
        const tenant = ambientTenant(context);

        const target = typeof targetField === "string" && targetField.length > 0
            ? this._target(bundle, entity, targetField, inputs)
            : undefined;

        const stored: IStoredFile[] = [];
        for (const file of files) {
            stored.push(await this._store({
                fileInput: file, filenameOverride, assetType, mode, target, user, tenant, jobId, log,
                meta: inputs.meta as IValues | undefined,
            }));
        }

        // A new version keeps its place in the field; everything else is attached in one write.
        const attach = stored.filter((file) => !file.versioned).map((file) => file.assetHid);
        if (target && attach.length > 0) {
            const updated = await this._attach({
                user, tenant, ...target,
                assetHids: attach,
                replace: mode === "replace",
            });
            if (!updated) {
                throw new Error(`Attaching ${attach.join(", ")} to ${target.id} was refused (not found or foreign tenant)`);
            }
        }

        const first = stored[0];
        return {
            outputs: {
                ...(first ? { assetHid: first.assetHid, filename: first.filename } : {}),
                assetHids: stored.map((file) => file.assetHid),
                ...(first?.asset ? { asset: first.asset } : {}),
                versioned: first?.versioned ?? false,
            },
        };
    }


    /** Store one entry of the `file` input: link an existing asset, or read the file's bytes and
     *  upload them as a new asset — or, in version mode, as a new version of the same-named asset
     *  in the target field. */
    private async _store(args: {
        fileInput: unknown;
        filenameOverride: string | undefined;
        assetType: unknown;
        mode: unknown;
        target: { bundle: string; entity: string; id: string; field: string } | undefined;
        user: INodeExecuteArgs["user"];
        tenant: string | undefined;
        jobId: string;
        meta: IValues | undefined;
        log: INodeExecuteArgs["log"];
    }): Promise<IStoredFile> {
        const { fileInput, filenameOverride, assetType, mode, target, user, tenant, jobId, meta, log } = args;
        if (isAssetHid(fileInput)) {
            // Already an asset: nothing to upload, the node only links it. There
            // are no bytes to version with, so `version` links like `append`.
            log("info", `Linking existing asset ${fileInput}`);
            return { assetHid: fileInput, filename: filenameOverride ?? "", versioned: false };
        }
        if (typeof assetType !== "string" || assetType.length === 0) {
            throw new Error("Add asset node requires an asset type in its configuration");
        }
        const file = await this._readFile(fileInput, log, jobId);
        const filename = filenameOverride ?? file.filename;

        const versioned = mode === "version" && target
            ? await this._sameNamedAsset({ user, tenant, ...target, filename })
            : undefined;
        if (versioned) {
            // Same document again: new bytes in the SAME asset. The field
            // keeps its reference, the Versions module keeps the old file.
            const asset = await AssetResolver.getInstance().replaceBytes({
                user,
                id: versioned,
                filename,
                mimeType: file.contentType,
                data: file.data,
                tenant,
            });
            log("info", `Stored ${filename} as a new version of ${versioned}`);
            return { assetHid: versioned, filename, asset, versioned: true };
        }

        const asset = await AssetResolver.getInstance().upload({
            user,
            assetType,
            filename,
            mimeType: file.contentType,
            data: file.data,
            meta,
            tenant,
        });
        return { assetHid: String(asset._hid), filename, asset, versioned: false };
    }


    /** The record and field the asset goes to — config binding plus the `id` input. */
    private _target(
        bundle: unknown,
        entity: unknown,
        field: string,
        inputs: Record<string, unknown>,
    ): { bundle: string; entity: string; id: string; field: string } {
        if (typeof bundle !== "string" || typeof entity !== "string" || !bundle || !entity) {
            throw new Error("Add asset node requires bundle and entity to attach the asset");
        }
        return { bundle, entity, field, id: requiredString("Add asset node", inputs, "id") };
    }


    /**
     * The asset in the target field that carries `filename` — the document a
     * re-run produces again. The filename is the key because it is what stays
     * stable for "the same document" (the offer number is in it), while every
     * render is new bytes.
     *
     * The field holds asset HIDS — populating a record does not resolve asset
     * references — so each entry's record is read for its filename. Through
     * the AssetResolver, so the job's identity decides what it may see; an
     * asset it cannot read is simply not a candidate.
     */
    private async _sameNamedAsset(args: {
        user: INodeExecuteArgs["user"];
        bundle: string;
        entity: string;
        id: string;
        field: string;
        filename: string;
        tenant?: string;
    }): Promise<string | undefined> {
        const { user, bundle, entity, id, field: name, filename, tenant } = args;
        const current = await ContentResolver.getInstance().getContentById({ user, bundle, entity, id, tenant });
        const held = current?.[name];
        const entries = Array.isArray(held) ? held : (held ? [held] : []);
        for (const entry of entries) {
            const hid = typeof entry === "string"
                ? entry
                : (entry && typeof entry === "object" && "_hid" in entry ? String((entry as { _hid: unknown })._hid) : undefined);
            if (!hid) continue;
            const known = entry && typeof entry === "object" ? (entry as { filename?: unknown }).filename : undefined;
            const record = known === undefined
                ? await AssetResolver.getInstance().getById({ user, id: hid, tenant }).catch(() => undefined)
                : { filename: known };
            if (record?.filename === filename) return hid;
        }
        return undefined;
    }


    /**
     * The bytes of whatever the `file` input carries. An app file is fetched
     * from the producing app over the container network — NOT from a
     * free-form URL: an author-supplied address would turn the node into an
     * SSRF lever, so the reference names an app and the registry resolves its
     * host. Only INSTALLED apps are reachable, exactly like for AppNode.
     */
    private async _readFile(
        fileInput: unknown,
        log: INodeExecuteArgs["log"],
        jobId: string,
    ): Promise<{ data: Readable; filename: string; contentType: string }> {
        if (isTaskFileReference(fileInput)) {
            // Parked at a user task by an assignee (Capture photo): the core reads its own blob
            // store. Only the job that owns the task may take it — a reference copied into another
            // run must not hand out another job's files.
            const tasks = WorkflowTaskService.getInstance();
            const task = await tasks.getById(fileInput.task);
            if (!task || String(task.jobId) !== jobId) {
                throw new Error(`The file "${fileInput.filename}" belongs to a task of another workflow run`);
            }
            const entry = tasks.parkedFile(task, fileInput.file);
            if (!entry) {
                throw new Error(`The file "${fileInput.filename}" is no longer parked at its task ${fileInput.task}`);
            }
            log("info", `Reading ${entry.filename} from task ${fileInput.task}`);
            return {
                data: await BlobService.getInstance().getStream(entry.key),
                filename: entry.filename,
                contentType: entry.contentType,
            };
        }

        if (isAppFileReference(fileInput)) {
            const url = this._appFileUrl(fileInput);
            log("info", `Fetching ${fileInput.filename} from app ${fileInput.app}`);
            try {
                const response = await Axios.get<Readable>(url, {
                    responseType: "stream",
                    headers: { [APP_FILE_TOKEN_HEADER]: fileInput.token },
                    timeout: FETCH_TIMEOUT_MS,
                });
                return {
                    data: response.data,
                    filename: fileInput.filename,
                    contentType: fileInput.contentType
                        ?? String(response.headers["content-type"] ?? DEFAULT_CONTENT_TYPE),
                };
            } catch (e) {
                if (Axios.isAxiosError(e)) {
                    const status = e.response?.status;
                    if (status === 404) {
                        // Two different 404s: a park past its window is the author's to
                        // re-run; one still inside it means the app lost the file (it
                        // restarted, or does not serve its file route) — re-running the
                        // same app would fail the same way, so say which one it is.
                        const expiresAt = fileInput.expiresAt ? Date.parse(fileInput.expiresAt) : Number.NaN;
                        const expired = Number.isFinite(expiresAt) && expiresAt <= Date.now();
                        throw new Error(expired
                            ? `The file of app "${fileInput.app}" is no longer available `
                                + `(parked until ${fileInput.expiresAt}) — run the producing node again`
                            : `App "${fileInput.app}" does not know the file ${fileInput.path} `
                                + `although it is parked until ${fileInput.expiresAt ?? "unknown"} — `
                                + `the app restarted since, or does not serve its file route`);
                    }
                    throw new Error(`Fetching the file from app "${fileInput.app}" failed`
                        + (status !== undefined ? ` with HTTP ${status}` : `: ${e.message}`));
                }
                throw e;
            }
        }

        if (isInlineFileReference(fileInput)) {
            const { base64, contentType } = decodeDataUri(fileInput.data);
            const buffer = Buffer.from(base64, "base64");
            if (buffer.length === 0) {
                throw new Error("Add asset node received an inline file with no readable base64 data");
            }
            return {
                data: Readable.from(buffer),
                filename: fileInput.filename,
                contentType: fileInput.contentType ?? contentType ?? DEFAULT_CONTENT_TYPE,
            };
        }

        throw new Error("Add asset node requires a `file` input: a file reference of an app node or a user task, "
            + "an inline { filename, data } payload, an existing asset hid, or a list of those");
    }


    /** Fetch url of a parked app file — host/port from the app registry. */
    private _appFileUrl(reference: IAppFileReference): string {
        const app = AppService.getInstance().allApps.find(
            (candidate) => candidate.name === reference.app && candidate.installed,
        );
        if (!app) {
            throw new Error(`Add asset node cannot reach app "${reference.app}" — no installed app of that name`);
        }
        const path = reference.path.startsWith("/") ? reference.path : `/${reference.path}`;
        return `http://${app.host}:${app.port}${path}`;
    }


    /**
     * Writes the assets onto the target field through the ContentResolver, so
     * the job's identity, its permissions and the content events apply just
     * like on the REST path. Append reads the field first: a multiple keeps
     * what it holds, a single-value field has nothing to append to and
     * replaces. One asset is written as the plain hid (a single-value field),
     * several as a list — which a single-value field's validation refuses.
     */
    private async _attach(args: {
        user: INodeExecuteArgs["user"];
        bundle: string;
        entity: string;
        id: string;
        field: string;
        assetHids: string[];
        replace: boolean;
        tenant?: string;
    }): Promise<IValues | undefined> {
        const { user, bundle, entity, id, field: name, assetHids, replace, tenant } = args;
        let value: unknown = assetHids.length === 1 ? assetHids[0] : assetHids;

        if (!replace) {
            const current = await ContentResolver.getInstance().getContentById({ user, bundle, entity, id, tenant });
            const held = current?.[name];
            if (Array.isArray(held)) {
                // Hids only: a populated entry would be written back as a
                // whole record and fail the reference field's validation.
                const hids = held
                    .map((entry) => typeof entry === "string"
                        ? entry
                        : (entry && typeof entry === "object" && "_hid" in entry ? String((entry as { _hid: unknown })._hid) : undefined))
                    .filter((entry): entry is string => entry !== undefined && entry.length > 0);
                value = [...hids, ...assetHids];
            }
        }

        return ContentResolver.getInstance().updateContent({
            user, bundle, entity, id,
            content: { [name]: value } as unknown as IValues,
            tenant,
        });
    }
}
