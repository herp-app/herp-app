import type { FastifyRequest } from "fastify";
import type { MultipartFile, MultipartValue } from "@fastify/multipart";
import DataError from "../../../system/systemLogMessages/DataError.js";

/**
 * @file Shared helpers of the multipart upload routes (assets, workflow task files): read the one
 * file part of a request and the text fields sent before it.
 */

/** Read a text field off a multipart request ({@link MultipartFile.fields}). */
export function fieldValue(file: MultipartFile, name: string): string | undefined {
    const field = file.fields[name] as MultipartValue<string> | undefined;
    return field && "value" in field ? String(field.value) : undefined;
}

/** The file part of a multipart request; a request without one is the client's error. `options`
 *  narrows the transport limits of this one request (see @fastify/multipart `request.file`). */
export async function requireFile(request: FastifyRequest, options?: Parameters<FastifyRequest["file"]>[0]): Promise<MultipartFile> {
    const file = await request.file(options);
    if (!file) {
        throw new DataError({ message: "Multipart upload requires a file part", readableOnUi: true, variant: "warning" });
    }
    return file;
}
