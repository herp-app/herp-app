import type { ModelStatic } from "sequelize";
import type { ISyncTable } from "../interfaces/interfaces.js";
import type { HashModel } from "../sync/HashTable.js";
import type { ISyncTableStatus } from "../sync/Sync.js";
import type { IConfiguration } from "../index.js";
import type { IValues } from "herp-types";
import Adapter from "../adapter/Adapter.js";
import HashTable from "../sync/HashTable.js";
import HerpService from "herp-service";

export default class AdapterTable {
    public readonly name: string;
    public readonly tableName: string;
    public readonly entity: string;
    public readonly syncOrder: number;
    protected table: ISyncTable;
    protected service: Adapter;
    protected hashTableModel?: ModelStatic<HashModel>;
    protected hashTable: HashTable;

    protected _status: ISyncTableStatus;
    protected herp: HerpService<IConfiguration>;


    constructor (table: ISyncTable, service: Adapter, hashTable: HashTable, herp: HerpService<IConfiguration>) {
        this.table = table;
        this.name = table.name;
        this.tableName = table.table;
        this.entity = table.entity;
        this.service = service;
        this.syncOrder = table.syncOrder ? table.syncOrder : 1;
        this.hashTable = hashTable;
        this.herp = herp;

        this._status = {
            name: this.table.serviceName + "_" + this.table.name,
            numberOfElements : 0,
            processedElements: 0,
            donePercentage: 0,
            status: "done",
        }
    }

    public async init() {
        this.hashTableModel = await this.hashTable.createHashtable(this.service.name + "_" + this.name);
    }

    public reset() {
        
    }

    public async syncItemToTable(newData: IValues): Promise<any> {

    }

    public async syncItemToHerp(id: number): Promise<any> {

    }

    public async syncAllToHerpEnqueue(): Promise<ISyncTableStatus> {
        return this._status;
    }
    public async syncAllToHerpStart(): Promise<ISyncTableStatus> {
        return this._status
    }
    public status(): ISyncTableStatus {
        return this._status;
    }

}