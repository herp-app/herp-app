import type { ITransformerResolveMultiple, SyncDirection } from "../interfaces/interfaces.js";
import type { IConfiguration } from "../index.js";
import Fs from "fs";
import Path from "path";
import Adapter from "../adapter/Adapter.js";
import HerpService from "herp-service";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname  = Path.dirname(__filename);

export default async function resolveMultiple(herp: HerpService<IConfiguration>, transformer: ITransformerResolveMultiple, options: {direction: SyncDirection, service: Adapter}, valueToHandle: unknown, valueBefore?: unknown) {
    if (!valueToHandle && !valueBefore) {
        return undefined;
    }
   


    if (options.direction === "toHerp") {
        const [bundle, entity] = transformer.toHerp.entity.split("__");

        const valuesFromQuery = await options.service.query<Array<{[key: string]: unknown}>>(transformer.toHerp.query.replace("%columnName%", String(valueToHandle)));

        let output = [];
        if (valuesFromQuery) {
            let values = [];
            for (const singleValue of valuesFromQuery) {
                // Resolve every single Value
                let valueToSearch = singleValue[transformer.toHerp.columnName];

                const funcPath = Path.join(__dirname, "..", "..", "configuration", "sync.js");

                if (transformer.toHerp.valueFnc && Fs.statSync(funcPath)) {
                    const funcName = transformer.toHerp.valueFnc;
                    const { default: syncFunctions } = await import(funcPath);
                    if (syncFunctions[funcName]) {
                        valueToSearch = syncFunctions[funcName](undefined, valueToHandle);
                    }
                }

                values.push(valueToSearch);
            }

            try {
                const results = await herp.connector.content.list(bundle, entity, {filter: JSON.stringify({fields: {[transformer.toHerp.fieldName]: {$in: values}}})});
        
                if (results.data.length >= 1) {
                    for (const data of results.data) {
                        output.push(data._hid);
                    }
                }
            } catch (e) {
                console.log("Error multiple resolving", bundle, entity, JSON.stringify({fields: {[transformer.toHerp.fieldName]: {$in: values}}}), e);
            }
            
        }

        return output;
    }


    


    // when no valueBefore is given.
    return transformer.toTable.fallBackValue;
}