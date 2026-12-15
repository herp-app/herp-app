import type { ISyncTable } from "../interfaces/interfaces.js";
import type Adapter from "../adapter/Adapter.js";
import type HashTable from "../sync/HashTable.js";
import type { IHerpClient } from "../sync/HerpClient.js";
import type { ValueFunctions } from "../transformers/valueFnc.js";
import FirebirdAdapter from "../adapter/FirebirdAdapter.js";
import AdapterTable, { type AdapterTableOptions } from "./AdapterTable.js";

/**
 * @file Builds the AdapterTable of one sync table and installs its Firebird change trigger when the
 * source uses the change feed.
 */

/**
 * Wire a parsed ISyncTable into the engine. Firebird needs an extra per-table
 * trigger installation step which we do here; everything else is uniform.
 */
export default function adapterTableFactory(
    table: ISyncTable,
    adapters: Adapter[],
    herp: IHerpClient,
    hashTable: HashTable,
    valueFns: ValueFunctions,
    options: AdapterTableOptions = {},
): AdapterTable {
    const adapter = adapters.find((a) => a.name === table.serviceName);
    if (!adapter) {
        throw new Error(
            `SyncTable "${table.name}" references unknown service "${table.serviceName}"`,
        );
    }

    // The trigger feeds the change feed: none for a source without one.
    if (adapter instanceof FirebirdAdapter && adapter.capabilities.changeFeed) {
        adapter
            .installTrigger(table.table)
            .catch((e) =>
                console.warn(
                    `Firebird trigger install for ${table.table} skipped:`,
                    (e as Error).message,
                ),
            );
    }

    return new AdapterTable(table, adapter, herp, hashTable, valueFns, options);
}
