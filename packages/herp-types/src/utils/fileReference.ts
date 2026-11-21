import type { IAppFileReference, IFileReference, IInlineFileReference, ITaskFileReference } from "../IFileReference.js";
import { FILE_REFERENCE_KINDS } from "../IFileReference.js";

/**
 * @file Shape guards of the file-reference contract, shared by the producing side
 * (the SDK and the core's capture task nodes build them) and the consuming side
 * (the core's Add-asset node branches on them). One implementation, so a
 * producer can never emit a shape the consumer refuses.
 */

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string =>
    typeof value === "string" && value.length > 0;

/** A file parked in an app, fetchable by the core. */
export function isAppFileReference(value: unknown): value is IAppFileReference {
    if (!isPlainObject(value) || value.kind !== FILE_REFERENCE_KINDS.app) return false;
    return isNonEmptyString(value.app)
        && isNonEmptyString(value.path)
        && isNonEmptyString(value.token)
        && isNonEmptyString(value.filename);
}

/** A file carried inline as base64 / data URI. */
export function isInlineFileReference(value: unknown): value is IInlineFileReference {
    if (!isPlainObject(value) || value.kind !== FILE_REFERENCE_KINDS.inline) return false;
    return isNonEmptyString(value.filename) && isNonEmptyString(value.data);
}

/** A file parked at a workflow user task, read by the core from its own blob store. */
export function isTaskFileReference(value: unknown): value is ITaskFileReference {
    if (!isPlainObject(value) || value.kind !== FILE_REFERENCE_KINDS.task) return false;
    return isNonEmptyString(value.task)
        && isNonEmptyString(value.file)
        && isNonEmptyString(value.filename);
}

/** Any reference shape. */
export function isFileReference(value: unknown): value is IFileReference {
    return isAppFileReference(value) || isInlineFileReference(value) || isTaskFileReference(value);
}

/**
 * The payload of a base64 string with or without its `data:<type>;base64,`
 * prefix, plus the content type the prefix declared. Whitespace goes: a
 * base64 blob that travelled through yml or a text widget can carry newlines.
 */
export function decodeDataUri(data: string): { base64: string; contentType?: string } {
    const match = /^data:([^;,]*);base64,(.*)$/s.exec(data);
    if (match) {
        const declared = match[1] ?? "";
        return {
            base64: (match[2] ?? "").replace(/\s+/g, ""),
            ...(declared.length > 0 ? { contentType: declared } : {}),
        };
    }
    return { base64: data.replace(/\s+/g, "") };
}
