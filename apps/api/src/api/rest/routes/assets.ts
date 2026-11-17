import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { MultipartFile } from "@fastify/multipart";
import type { IValues } from "../../../system/fields/BaseCollection.js";
import type { IBlobRange } from "../../../system/blobs/BlobStorageAdapter.js";
import AssetResolver from "../../../resolvers/AssetResolver.js";
import { BlobNotFoundError } from "../../../system/blobs/BlobStorageAdapter.js";
import DataError from "../../../system/systemLogMessages/DataError.js";
import { fieldValue, requireFile } from "../general/multipart.js";
import { setFileSafetyHeaders } from "../general/fileHeaders.js";

/**
 * @file REST routes of assets: multipart upload, blob and preview streaming with ranges and
 * conditional requests, version downloads, byte replacement and meta updates, all through
 * AssetResolver. The multipart helpers live in general/multipart.ts; every route that streams
 * bytes sets its type and safety headers through general/fileHeaders.ts (one well-formed type,
 * no sniffing, everything but a PDF sandboxed) — on a 304 too.
 */

function parseMeta(file: MultipartFile): IValues | undefined {
    const raw = fieldValue(file, "meta");
    if (!raw) { return undefined; }
    try {
        return JSON.parse(raw) as IValues;
    } catch {
        throw new DataError({ message: "Invalid meta JSON on upload", readableOnUi: true, variant: "warning" });
    }
}

/**
 * Parse an HTTP `Range` header ("bytes=start-end", suffix form supported)
 * into an inclusive blob range. Returns undefined for no/unsupported header;
 * null for a syntactically valid but unsatisfiable range (→ 416).
 */
function parseRange(header: string | undefined, size: number): IBlobRange | undefined | null {
    if (!header) { return undefined; }
    const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
    if (!match || (match[1] === "" && match[2] === "")) { return undefined; }
    if (match[1] === "") {
        // Suffix form: last N bytes.
        const suffix = Number(match[2]);
        if (suffix === 0) { return null; }
        return { start: Math.max(0, size - suffix), end: size - 1 };
    }
    const start = Number(match[1]);
    const end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
    if (start >= size || start > end) { return null; }
    return { start, end };
}

/**
 * Conditional-request headers for content-addressed bytes. The key IS the
 * content, so it serves as the ETag; the URL (`/assets/:id/…`) stays the same
 * when the bytes are replaced, hence `no-cache`: the browser keeps the bytes
 * but asks every time, and an unchanged key answers 304 without a body.
 * Returns true when the caller's copy is current and the 304 was sent.
 */
function sendNotModifiedIfCurrent(request: FastifyRequest, reply: FastifyReply, key: string): boolean {
    // The prefix names the header set: a copy a browser kept from before the file safety headers
    // no longer matches, so it is fetched once more with them.
    const etag = `"s1-${key}"`;
    reply.header("etag", etag);
    reply.header("cache-control", "private, no-cache");
    const ifNoneMatch = request.headers["if-none-match"];
    const tags = (Array.isArray(ifNoneMatch) ? ifNoneMatch.join(",") : ifNoneMatch ?? "").split(",").map((tag) => tag.trim());
    if (tags.includes(etag) || tags.includes("*")) {
        reply.status(304).send();
        return true;
    }
    return false;
}

/** Stream an asset blob honouring range requests (video / large PDF / WebDAV). */
async function sendBlob(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply): Promise<FastifyReply> {
    const asset = AssetResolver.getInstance();
    // Size and permissions first — the range can only be resolved against the
    // real size, and a current copy needs no stream at all.
    const { blob, filename, stat } = await asset.getBlobInfo({ user: request.User, id: request.params.id, tenant: request.tenant });

    setFileSafetyHeaders(reply, blob.mimeType);
    if (sendNotModifiedIfCurrent(request, reply, blob.key)) {
        return reply;
    }

    const range = parseRange(request.headers.range, stat.size);
    if (range === null) {
        return reply.status(416).header("content-range", `bytes */${stat.size}`).send();
    }

    const { stream } = await asset.getBlobStream({ user: request.User, id: request.params.id, range: range ?? undefined, tenant: request.tenant });

    reply.header("accept-ranges", "bytes");
    reply.header("content-disposition", `inline; filename="${encodeURIComponent(filename)}"`);
    if (range) {
        reply.status(206);
        reply.header("content-range", `bytes ${range.start}-${range.end}/${stat.size}`);
        reply.header("content-length", (range.end as number) - range.start + 1);
    } else {
        reply.status(200);
        reply.header("content-length", stat.size);
    }
    // Async-handler contract: return the reply after send() — otherwise
    // fastify fulfills the resolved undefined as a SECOND (empty) payload
    // and aborts the still-piping stream at 0 bytes.
    return reply.send(stream);
}

/** Stream a previous version's file bytes as an attachment (download). */
async function sendVersionBlob(request: FastifyRequest<{ Params: { id: string; versionId: string } }>, reply: FastifyReply): Promise<FastifyReply> {
    const { stream, blob, filename } = await AssetResolver.getInstance().getVersionBlobStream({
        user: request.User,
        id: request.params.id,
        versionId: request.params.versionId,
        tenant: request.tenant,
    });
    setFileSafetyHeaders(reply, blob.mimeType);
    reply.header("content-disposition", `attachment; filename="${encodeURIComponent(filename)}"`);
    // See sendBlob: return the reply after send() so the stream isn't truncated.
    return reply.send(stream);
}


export function routeAssets(fastify: FastifyInstance) {

    // Upload — multipart with a `file` part plus `assetType` (hid) and
    // optional `meta` (JSON) fields.
    fastify.route({
        method: 'POST',
        url: '/api/assets',
        schema: {
            description: 'Upload a file as a new Asset (multipart: file, assetType, meta?)',
            tags: ['assets'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
        },
        handler: async function (request, reply) {
            const file = await requireFile(request);
            const assetType = fieldValue(file, "assetType");
            if (!assetType) {
                throw new DataError({ message: "Upload requires an assetType field", readableOnUi: true, variant: "warning" });
            }

            const created = await AssetResolver.getInstance().upload({
                user: request.User,
                assetType,
                filename: file.filename,
                mimeType: file.mimetype,
                data: file.file,
                meta: parseMeta(file),
                tenant: request.tenant,
            });
            reply.status(200).send(created);
        }
    });


    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/assets/:id',
        schema: {
            description: 'Get asset metadata by id',
            tags: ['assets'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: "string" }
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const assetContent = await AssetResolver.getInstance().getById({ user: request.User, id: request.params.id, tenant: request.tenant });
            reply.status(200).send(assetContent);
        }
    });


    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/assets/:id/blob',
        schema: {
            description: 'Stream the original file bytes (supports HTTP range)',
            tags: ['assets'],
            security: [
                {
                    "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: "string" }
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            try {
                return await sendBlob(request, reply);
            } catch (error) {
                if (error instanceof BlobNotFoundError) {
                    return reply.status(404).send({ message: "Blob not found" });
                }
                throw error;
            }
        }
    });


    fastify.route<{ Params: { id: string } }>({
        method: 'GET',
        url: '/api/assets/:id/preview',
        schema: {
            description: 'Stream the cached preview image (404 while none exists)',
            tags: ['assets'],
            security: [
                {
                    "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: "string" }
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            let preview: Awaited<ReturnType<AssetResolver["getPreviewStream"]>>;
            try {
                preview = await AssetResolver.getInstance().getPreviewStream({ user: request.User, id: request.params.id, tenant: request.tenant });
            } catch (error) {
                // The source file is gone from the blob store: there is no preview to
                // render, which is the 404 the blob route answers too — not a server
                // error logged on every render of the gallery.
                if (error instanceof BlobNotFoundError) {
                    return reply.status(404).send({ message: "No preview available" });
                }
                throw error;
            }
            if (!preview) {
                return reply.status(404).send({ message: "No preview available" });
            }
            setFileSafetyHeaders(reply, preview.mimeType);
            if (sendNotModifiedIfCurrent(request, reply, preview.key)) {
                preview.stream.destroy();
                return reply;
            }
            return reply.status(200).send(preview.stream);
        }
    });


    // Stream a previous version's file bytes (download). Gated by Asset read on
    // the current asset; accepted by the media cookie so anchor downloads work.
    fastify.route<{ Params: { id: string; versionId: string } }>({
        method: 'GET',
        url: '/api/assets/:id/versions/:versionId/blob',
        schema: {
            description: "Download the file bytes as they were at a specific version",
            tags: ['assets'],
            security: [
                {
                    "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: "string" },
                    versionId: { type: "string" }
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            try {
                return await sendVersionBlob(request, reply);
            } catch (error) {
                if (error instanceof BlobNotFoundError) {
                    return reply.status(404).send({ message: "Blob not found" });
                }
                throw error;
            }
        }
    });


    // Replace bytes (multipart, new Version via the Versions module) OR
    // update meta (JSON body {meta}).
    fastify.route<{ Params: { id: string } }>({
        method: 'PUT',
        url: '/api/assets/:id',
        schema: {
            description: 'Replace the file bytes (multipart) or update meta (JSON {meta})',
            tags: ['assets'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: "string" }
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            if (request.isMultipart()) {
                const file = await requireFile(request);
                const updated = await AssetResolver.getInstance().replaceBytes({
                    user: request.User,
                    id: request.params.id,
                    filename: file.filename,
                    mimeType: file.mimetype,
                    data: file.file,
                    tenant: request.tenant,
                });
                reply.status(200).send(updated);
                return;
            }

            const body = request.body as { meta?: IValues } | undefined;
            if (!body?.meta) {
                throw new DataError({ message: "PUT expects a multipart file or a JSON body with meta", readableOnUi: true, variant: "warning" });
            }
            const updated = await AssetResolver.getInstance().updateMeta({
                user: request.User,
                id: request.params.id,
                meta: body.meta,
                tenant: request.tenant,
            });
            reply.status(200).send(updated);
        }
    });


    // Preview write-back — target for the AssetType's previewService
    // (invoked by the on-create workflow via AppNode).
    fastify.route<{ Params: { id: string } }>({
        method: 'PUT',
        url: '/api/assets/:id/preview',
        schema: {
            description: 'Store the generated preview image for an asset (multipart)',
            tags: ['assets'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: "string" }
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const file = await requireFile(request);
            const updated = await AssetResolver.getInstance().setPreview({
                user: request.User,
                id: request.params.id,
                mimeType: file.mimetype,
                data: file.file,
                tenant: request.tenant,
            });
            reply.status(200).send(updated);
        }
    });


    fastify.route<{ Params: { id: string } }>({
        method: 'DELETE',
        url: '/api/assets/:id',
        schema: {
            description: 'Delete an asset (bytes are collected by the blob GC)',
            tags: ['assets'],
            response: 200,
            security: [
                {
                    "Authorization": []
                }
            ],
            params: {
                type: 'object',
                properties: {
                    id: { type: "string" }
                },
                additionalProperties: false
            },
        },
        handler: async function (request, reply) {
            const removed = await AssetResolver.getInstance().delete({ user: request.User, id: request.params.id, tenant: request.tenant });
            reply.status(200).send(removed);
        }
    });
}
