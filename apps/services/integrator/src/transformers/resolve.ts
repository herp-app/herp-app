import type { ITransformerResolve, SyncDirection } from "../interfaces/interfaces.js";
import type { IConfiguration } from "../index.js";
import Adapter from "../adapter/Adapter.js";
import { valueFnc } from "./transformerHelper.js";
import HerpService from "herp-service";

export default async function resolve(herp: HerpService<IConfiguration>, transformer: ITransformerResolve, options: {direction: SyncDirection, service: Adapter, mandatory: boolean}, valueToHandle: unknown, valueBefore?: unknown) {
    if (!valueToHandle && !options.mandatory) {
        return undefined;
    }
    if (!valueToHandle && options.mandatory) {
        return transformer.toHerp.fallBackValue;
    }

    if (options.direction === "toHerp") {
        const [bundle, entity] = transformer.toHerp.entity.split("__");
        let valueToSearch = valueToHandle;

        if (transformer.toHerp.valueFnc) {
            valueToSearch = await valueFnc(transformer.toHerp.valueFnc, valueToHandle);
        }

        try {
            const results = await herp.connector.content.listRaw(bundle, entity, {filter: JSON.stringify({fields: {[transformer.toHerp.fieldName]: { $eq: valueToSearch}}})});
    
           if (results.data.length >= 1) {
                return results.data[0]._hid;
           }
        } catch (e) {
            console.log("Error resolving", bundle, entity, transformer.toHerp.fieldName, valueToSearch, e);
        }

        return transformer.toHerp.fallBackValue;
    }



    if (options.direction === "toTable") {
        let valueToSearch = valueToHandle;
        
        // This block only runs when the value is also a reference on herp side.
        // herpField is only needed here to get the field value to compare with
        if (typeof valueToHandle === "string" && valueToHandle.startsWith("Content__")) {
            console.log("Value to search", valueToSearch);
            // Get data form herp
            // const [, bundle, entity] = valueToHandle.split(".")[0].split("__");

            try {
                const result = await herp.connector.content.get(valueToHandle);
        
               if (result) {
                    valueToSearch = String(result.values[transformer.toTable.herpField]);
               }
            } catch (e) {
                console.log("Error resolving", valueToSearch, e);
            }
        }

        // Resolve in db
        if (valueToSearch) {

            // value function
            if (transformer.toTable.valueFnc) {
                valueToSearch = String(await valueFnc(transformer.toTable.valueFnc, valueToSearch));
            }

            const query = transformer.toTable.lookupQuery.replace("%value%", String(valueToSearch));
            try {
                const result = await options.service.query<Array<{[key: string]: unknown}>>(query);
                if (result && result.length >= 1 && result[0][transformer.toTable.columnName]) {
                    return result[0][transformer.toTable.columnName];
                }
            } catch (e) {
                console.log("Resolve error in ", query);
            }
        }


        return transformer.toTable.fallBackValue;
    }
}