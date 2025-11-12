import type { ISyncTable } from "../interfaces/interfaces.js";
import type { IConfiguration } from "../index.js";
import FirebirdAdapter from "../adapter/FirebirdAdapter.js";
import Adapter from "../adapter/Adapter.js";
import AdapterTable from "./AdapterTable.js";
import FirebirdAdapterTable from "./FirebirdAdapterTable.js";
import HashTable from "../sync/HashTable.js";
import HerpService from "herp-service";

export default function adapterTableFactory(table: ISyncTable, services: Adapter[], hashTable: HashTable, herp: HerpService<IConfiguration>) {
    const service = services.find(item => item.name === table.serviceName);
    if (!service) return new AdapterTable(table, services[0], hashTable, herp);

    if (service instanceof FirebirdAdapter) {
        return new FirebirdAdapterTable(table, service, hashTable, herp);
    }

    return new AdapterTable(table, services[0], hashTable, herp);
}