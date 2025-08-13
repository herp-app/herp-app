import { SyncDirection, Transformers } from "../interfaces/interfaces";
import Adapter from "../adapter/Adapter";
import addStrings from "./addStrings";
import customFunction from "./customFunction";
import resolve from "./resolve";
import resolveMultiple from "./resolveMultiple";
import toDataType from "./toDataType";
import HerpService from "herp-service";
import { IConfiguration } from "..";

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