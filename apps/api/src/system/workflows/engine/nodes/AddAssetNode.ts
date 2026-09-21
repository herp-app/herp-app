import type { IValues } from "../../../fields/BaseCollection.js";
import type { IAppFileReference, IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { Readable } from "node:stream";
import Axios from "axios";
import { APP_FILE_TOKEN_HEADER, WORKFLOW_NODE_TYPES } from "herp-types";
import { decodeDataUri, isAppFileReference, isInlineFileReference } from "herp-types/utils";
import { WorkflowNodeType } from "../NodeType.js";
import AppService from "../../../apps/AppService.js";
import AssetResolver from "../../../../resolvers/AssetResolver.js";
import ContentResolver from "../../../../resolvers/ContentResolver.js";
import { bundleBindingField, entityBindingField, field } from "./nodeFields.js";
import { ambientTenant, optionalString, requiredString } from "./nodeInputs.js";
import { validateEntityBinding } from "./configValidation.js";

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

/**
 * Puts a FILE into an asset and, optionally, onto a record's field — the
 * generic "a workflow produced a document" step. Apps therefore never need
 * asset write permissions of their own: an app node renders and publishes a
 * file reference, this node stores it under the job's identity.
 *
 * The `file` input is deliberately ONE mixed input instead of a variant
 * choice: authors bind `{{context(nodes:/render/pdf;)}}` and the node
 * branches on what arrives — a parked app file (bytes fetched from the app),
 * an inline base64 payload, or an existing asset hid (link only, no upload).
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
            description: "append (default): keep what the field holds and add the new asset. "
                + "A single-value field always replaces. "
                + "version: when the field already holds an asset with the same filename, its file is "
                + "replaced and the old one kept as a version; otherwise the asset is appended",
        }),
    };

    public override readonly inputSchema = {
        // `unknown`, not a typed file field: the value is whatever the
        // producing node published — an app file reference, an inline
        // payload or an asset hid. The node's own guards are the contract.
        file: field("file", "unknown", "File", {
            description: "File reference of an app node, an inline {filename, data} payload, or an existing asset hid",
        }),
        filename: field("filename", "string", "Filename", {
            optional: true,
            description: "Overrides the filename the file reference carries",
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
        assetHid: field("assetHid", "string", "Asset hid"),
        filename: field("filename", "string", "Filename"),
        asset: field("asset", "unknown", "Asset record", { optional: true }),
        versioned: field("versioned", "boolean", "Stored as a new version", {
            description: "true when an existing same-named asset got the new file as a version",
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

    public async execute({ config, inputs, context, user, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        const { assetType, bundle, entity, field: targetField, mode } = config as {
            assetType?: unknown; bundle?: unknown; entity?: unknown; field?: unknown; mode?: unknown;
        };
        const fileInput = inputs.file;
        const filenameOverride = optionalString("Add asset node", inputs, "filename");
        const tenant = ambientTenant(context);

        let assetHid: string;
        let asset: IValues | undefined;
        let filename: string;

        const target = typeof targetField === "string" && targetField.length > 0
            ? this._target(bundle, entity, targetField, inputs)
            : undefined;

        if (isAssetHid(fileInput)) {
            // Already an asset: nothing to upload, the node only links it. There
            // are no bytes to version with, so `version` links like `append`.
            assetHid = fileInput;
            filename = filenameOverride ?? "";
            log("info", `Linking existing asset ${assetHid}`);
        } else {
            if (typeof assetType !== "string" || assetType.length === 0) {
                throw new Error("Add asset node requires an asset type in its configuration");
            }
            const file = await this._readFile(fileInput, log);
            filename = filenameOverride ?? file.filename;

            const versioned = mode === "version" && target
                ? await this._sameNamedAsset({ user, tenant, ...target, filename })
                : undefined;
            if (versioned) {
                // Same document again: new bytes in the SAME asset. The field
                // keeps its reference, the Versions module keeps the old file.
                asset = await AssetResolver.getInstance().replaceBytes({
                    user,
                    id: versioned,
                    filename,
                    mimeType: file.contentType,
                    data: file.data,
                    tenant,
                });
                log("info", `Stored ${filename} as a new version of ${versioned}`);
                return { outputs: { assetHid: versioned, filename, asset, versioned: true } };
            }

            asset = await AssetResolver.getInstance().upload({
                user,
                assetType,
                filename,
                mimeType: file.contentType,
                data: file.data,
                meta: inputs.meta as IValues | undefined,
                tenant,
            });
            assetHid = String(asset._hid);
        }

        if (target) {
            const updated = await this._attach({
                user, tenant, ...target,
                assetHid,
                replace: mode === "replace",
            });
            if (!updated) {
                throw new Error(`Attaching ${assetHid} to ${target.id} was refused (not found or foreign tenant)`);
            }
        }

        return { outputs: { assetHid, filename, ...(asset ? { asset } : {}), versioned: false } };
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
    ): Promise<{ data: Readable; filename: string; contentType: string }> {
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

        throw new Error("Add asset node requires a `file` input: a file reference of an app node, "
            + "an inline { filename, data } payload, or an existing asset hid");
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
     * Writes the asset onto the target field through the ContentResolver, so
     * the job's identity, its permissions and the content events apply just
     * like on the REST path. Append reads the field first: a multiple keeps
     * what it holds, a single-value field has nothing to append to and
     * replaces.
     */
    private async _attach(args: {
        user: INodeExecuteArgs["user"];
        bundle: string;
        entity: string;
        id: string;
        field: string;
        assetHid: string;
        replace: boolean;
        tenant?: string;
    }): Promise<IValues | undefined> {
        const { user, bundle, entity, id, field: name, assetHid, replace, tenant } = args;
        let value: unknown = assetHid;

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
                value = [...hids, assetHid];
            }
        }

        return ContentResolver.getInstance().updateContent({
            user, bundle, entity, id,
            content: { [name]: value } as unknown as IValues,
            tenant,
        });
    }
}
