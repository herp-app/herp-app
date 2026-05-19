import type { SyncDirection, Transformers } from "../interfaces/interfaces.js";
import type Adapter from "../adapter/Adapter.js";
import type { IHerpClient } from "../sync/HerpClient.js";
import type { ValueFunctions } from "./valueFnc.js";

import addStrings from "./addStrings.js";
import customFunction from "./customFunction.js";
import resolve from "./resolve.js";
import resolveMultiple from "./resolveMultiple.js";
import toDataType from "./toDataType.js";

export interface TransformContext {
    direction: SyncDirection;
    adapter: Adapter;
    herp: IHerpClient;
    valueFns: ValueFunctions;
    mandatory: boolean;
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
            if (typeof valueToHandle === "string") {
                return addStrings(transformer, valueToHandle, valueBefore);
            }
            return valueToHandle;
        case "resolve":
            return resolve(transformer, ctx, valueToHandle, valueBefore);
        case "resolveMultiple":
            return resolveMultiple(transformer, ctx, valueToHandle, valueBefore);
        case "toDataType":
            return toDataType(transformer, ctx, valueToHandle);
        case "customFunction":
            return customFunction(transformer, ctx, valueToHandle, row);
        default:
            return valueToHandle;
    }
}
