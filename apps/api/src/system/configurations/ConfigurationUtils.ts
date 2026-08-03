import type { IValues } from "../fields/BaseCollection.js";
import BaseCollection from "../fields/BaseCollection.js";
import Schema from "../schemas/Schema.js";
import _ from 'lodash';
import ConfigurationDAO from "./ConfigurationDAO.js";
import { consoleLog } from "../utils/helper.js";

/**
 * Rebuild a service's registry from the configuration files, as if the process had just booted.
 *
 * Every config service fills its array once, in `init()`, and nothing re-reads the yml tree
 * afterwards — which is fine for the designers, because they update their own array by hand next to
 * the migration they write. It is not fine for anything that only writes files: a service
 * installation, or an operator editing a yml. Those need this.
 *
 * Two things make it more than "clear it and call init() again". The system-seeded configurations
 * are pushed unconditionally by every `init()`, so without emptying the array first each of them
 * would be present twice, with the same hid. And an `init()` may throw — FieldService gives up on
 * unresolvable dependencies — which would leave the registry not stale but *empty*, and an empty
 * registry is far worse than an outdated one. So the previous contents are kept until the rebuild
 * has succeeded, and put back if it has not.
 *
 * The arrays are emptied in place rather than replaced: callers hold the same array instance for the
 * lifetime of the process.
 */
export async function rebuildRegistry(registries: Array<Array<unknown>>, init: () => Promise<void>): Promise<void> {
    const previous = registries.map((registry) => [...registry]);

    const restore = () => {
        registries.forEach((registry, index) => {
            registry.length = 0;
            registry.push(...previous[index]);
        });
    };

    for (const registry of registries) {
        registry.length = 0;
    }

    try {
        await init();
    } catch (e) {
        restore();
        throw e;
    }
}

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