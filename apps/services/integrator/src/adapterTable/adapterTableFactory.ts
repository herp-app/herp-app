import { ISyncTable } from "../interfaces/interfaces";
import FirebirdAdapter from "../adapter/FirebirdAdapter";
import Adapter from "../adapter/Adapter";
import AdapterTable from "./AdapterTable";
import FirebirdAdapterTable from "./FirebirdAdapterTable";
import HashTable from "../sync/HashTable";
import HerpService from "herp-service";
import { IConfiguration } from "..";

export default function adapterTableFactory(table: ISyncTable, services: Adapter[], hashTable: HashTable, herp: HerpService<IConfiguration>) {
    const service = services.find(item => item.name === table.serviceName);
    if (!service) return new AdapterTable(table, services[0], hashTable, herp);

    if (service instanceof FirebirdAdapter) {
        return new FirebirdAdapterTable(table, service, hashTable, herp);
    }

    return new AdapterTable(table, services[0], hashTable, herp);
}