import type { IValues } from "../fields/BaseCollection.js";
import BaseCollection from "../fields/BaseCollection.js";
import Schema from "../schemas/Schema.js";
import _ from 'lodash';
import ConfigurationDAO from "./ConfigurationDAO.js";
import { consoleLog } from "../utils/helper.js";

export async function setConfiguration<T extends IValues, S extends Schema,  O extends BaseCollection>(configuration: T, schema: S, list: Array<O>, matcher: (item: O) => boolean): Promise<O> {
    let saveBack: boolean = false; // at the and if saveBack is true the configuration will be updating on the filesystem
    let outputConfiguration = configuration;

    // validate data with the layout schema
    try {
        const output = schema.build(configuration) as O;

        // if the schema manipulates the data e.g. missing _hid then we have to save it back to configuration files.
        if (!_.isEqual(configuration, output.values)) {
            outputConfiguration = output.values as T;
            saveBack = true;
        }


        const existingArrayIndex = list.findIndex(matcher);

        if (existingArrayIndex >= 0) {
            list[existingArrayIndex] = list[existingArrayIndex].schema.build(outputConfiguration, list[existingArrayIndex].values) as O;
            if (saveBack) {
                await ConfigurationDAO.getInstance().set(list[existingArrayIndex].values);
            }
            return list[existingArrayIndex];
        } else {
                list.push(output);
                if (saveBack) {
                    await ConfigurationDAO.getInstance().set(output.values);
                }
                return output;
        }
    } catch (e) {
        consoleLog(`The configuration ${outputConfiguration.name} is not valid`, e);
    }
}