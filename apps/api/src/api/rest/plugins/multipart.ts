import type { FastifyInstance } from "fastify";
import fastifyMultipart from "@fastify/multipart";

/**
 * Multipart/form-data support for the Asset upload endpoints. Files are
 * consumed as streams (never buffered whole — they pipe straight into the
 * content-addressed blob store). The global size cap is a transport guard;
 * the per-AssetType `constraints.maxBytes` is enforced in AssetService.
 */
export function pluginMultipart(fastify: FastifyInstance) {
    fastify.register(fastifyMultipart, {
        limits: {
            files: 1,
            fileSize: 5 * 1024 * 1024 * 1024, // 5 GiB transport cap
        },
    });
}
