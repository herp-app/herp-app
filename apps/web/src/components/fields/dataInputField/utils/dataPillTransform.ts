import { normalizeContextTransform } from "herp-expressions";
import type { ContextExpression } from "herp-expressions";
import type { PillParams } from "../nodes/PillComponent";

/**
 * @file The value transform of a data pill (`{{context(key:path;fallback;transform)}}`): splitting
 * the written transform (`count`, `truncate:120`) into the pill's inline params, writing them back,
 * and the context expression a pill stands for, which keeps only a transform herp-expressions reads.
 */

/** Length a truncate transform starts with when it is picked in the pill. */
export const DEFAULT_TRUNCATE_LENGTH = 120;

/** The pill's transform params: the transform's name ('' = the plain value) and the truncate
 *  length as written. */
export interface DataPillTransformParams {
    transform: string;
    length: string;
}

/** Splits a written transform into the pill's params. */
export function dataPillTransformParams(transform: string): DataPillTransformParams {
    const [name = "", length = ""] = transform.split(":");
    return { transform: name, length };
}

/**
 * Writes the pill's params back into a transform, always in canonical form so the pill never shows
 * a transform the saved template lacks. Picking truncate starts at the default length; while
 * truncate stays picked a typed positive integer becomes the length, and a malformed one (0 while
 * the input is cleared, 1.5, -3) keeps the previous valid length.
 */
export function dataPillTransform(next: PillParams, previous: string): string {
    const name = String(next.transform ?? "");
    if (name !== "truncate") return name;
    const initial = `truncate:${DEFAULT_TRUNCATE_LENGTH}`;
    if (dataPillTransformParams(previous).transform !== "truncate") return initial;
    return normalizeContextTransform(`truncate:${String(next.length ?? "")}`) ?? normalizeContextTransform(previous) ?? initial;
}

/** The context expression of a data pill; a transform herp-expressions does not read is left out. */
export function dataPillExpression(contextKey: string, path: string, fallback: string, transform: string | undefined): ContextExpression {
    const canonical = transform ? normalizeContextTransform(transform) : undefined;
    return { type: "context", contextKey, path, fallback, ...(canonical ? { transform: canonical } : {}) };
}
