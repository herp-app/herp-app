import type { SyncDirection, Transformers } from "../interfaces/interfaces.js";
import type { IConfiguration } from "../index.js";
import Adapter from "../adapter/Adapter.js";
import addStrings from "./addStrings.js";
import customFunction from "./customFunction.js";
import resolve from "./resolve.js";
import resolveMultiple from "./resolveMultiple.js";
import toDataType from "./toDataType.js";
import HerpService from "herp-service";

export default async function transform<T extends Transformers>(herp: HerpService<IConfiguration>, transformer: T, options: {direction: SyncDirection, service: Adapter, mandatory: boolean}, valueToHandle?: unknown, valueBefore?: unknown, row?: unknown) {

    switch(transformer.type) {
        case "addStrings":
            if (typeof valueToHandle === "string") {
                return await addStrings(transformer, options, valueToHandle, valueBefore);
            }
            return valueToHandle;

        case "resolve":
            return await resolve(herp, transformer, options, valueToHandle, valueBefore);

        case "resolveMultiple":
            return await resolveMultiple(herp, transformer, options, valueToHandle, valueBefore);

        case "toDataType":
            return await toDataType(transformer, options, valueToHandle, valueBefore);

        case "customFunction":
            return await customFunction(transformer, options, valueToHandle, row);

        default:
            return valueToHandle;
    }
}