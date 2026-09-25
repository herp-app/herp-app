import type { SyncDirection, Transformers } from "../interfaces/interfaces.js";
import type Adapter from "../adapter/Adapter.js";
import type { IHerpClient } from "../sync/HerpClient.js";
import type { IReportSink } from "../sync/RunReport.js";
import type { ValueFunctions } from "./valueFnc.js";

import addStrings from "./addStrings.js";
import customFunction from "./customFunction.js";
import measure from "./measure.js";
import resolve from "./resolve.js";
import resolveMultiple from "./resolveMultiple.js";
import rtfToText from "./rtfToText.js";
import toDataType from "./toDataType.js";

export interface TransformContext {
    direction: SyncDirection;
    adapter: Adapter;
    herp: IHerpClient;
    valueFns: ValueFunctions;
    mandatory: boolean;
    /** Per-row run-report sink; transformers record unresolved events here. */
    report?: IReportSink;
    /**
     * toTable only: lets a transformer emit an additional column value beside
     * the mapped one (e.g. measure writing the external unit key).
     */
    emitColumn?: (column: string, value: unknown) => void;
}

/**
 * Run one transformer on a value.
 *
 * Transformers receive a `TransformContext` so they don't need to fish
 * dependencies out of `this`-style adapters. The engine is the only place
 * that switches on `type`, keeping the transformer files pure functions.
 */
export default async function transform<T extends Transformers>(
    transformer: T,
    ctx: TransformContext,
    valueToHandle?: unknown,
    valueBefore?: unknown,
    row?: unknown,
): Promise<unknown> {
    switch (transformer.type) {
        case "addStrings":
            // Type handling (scalar coercion, null/undefined skip) lives in
            // addStrings itself — a string-only guard here silently broke
            // chains fed from numeric source columns.
            return addStrings(transformer, valueToHandle, valueBefore);
        case "resolve":
            return resolve(transformer, ctx, valueToHandle, valueBefore);
        case "resolveMultiple":
            return resolveMultiple(transformer, ctx, valueToHandle, valueBefore);
        case "toDataType":
            return toDataType(transformer, ctx, valueToHandle);
        case "measure":
            return measure(transformer, ctx, valueToHandle, row);
        case "rtfToText":
            return rtfToText(transformer, valueToHandle);
        case "customFunction":
            return customFunction(transformer, ctx, valueToHandle, row);
        default:
            return valueToHandle;
    }
}
