import type { ISyncTable } from "../interfaces/interfaces.js";
import type { IConfiguration } from "../index.js";
import type { IValues } from "herp-types";
import _ from "lodash";
import FirebirdService from "../adapter/FirebirdAdapter.js";
import HashTable from "../sync/HashTable.js";
import herp from "../sync/herp.js";
import transform from "../transformers/index.js";
import AdapterTable from "./AdapterTable.js";
import HerpService from "herp-service";


export default class FirebirdAdapter extends AdapterTable {

    declare protected service: FirebirdService;
    

    constructor(table: ISyncTable, service: FirebirdService, hashTable: HashTable, herp: HerpService<IConfiguration>) {
        super(table, service, hashTable, herp);
        this.service = service;
    }

    public async init() {
        await super.init();
        
        await this.service.query(`CREATE TRIGGER ${this.table.table}_SYNC FOR ${this.table.table} AFTER INSERT OR UPDATE
            AS
            BEGIN
                INSERT INTO HERPSYNC (ftable, fid, done) VALUES ('${this.table.table}', NEW.ID, 2);
            END
        `, undefined, {silent: true});

        this.service.on("update", async (job) => {
                if (this.tableName === job.FTABLE) {
                    try {
                        console.log("Got an update", job);
                        await this.syncItemToHerp(job.FID);
                    } catch (e) {
                        console.log(e);
                    }
                }
        });
    }

    public async syncItemToHerp(id: number) {
        if (!this.table.sync.toHerp) {
            return;
        }
        const toHerp = this.table.sync.toHerp;
        try {
            const result = await this.service.query<{[key: string]: unknown}[]>(toHerp.sources.main.id.replace("%id%", id.toString()));
            if (!result || (result && result.length <= 0)) return;
            const data = result[0];



            // Check if data is changed
            if (this.hashTableModel && !(await this.hashTable.hasTableChanged(this.hashTableModel, id.toString(), data))) {
                return;
           }

            let output = {};

            for (const map of toHerp.mapping) {
                let valueToHandle;
                        
                // try to find existing columns
                const columns = [map.column, ...map.fallbackColumns ? map.fallbackColumns : []];
                for (const col of columns) {
                    if (data[col] && !valueToHandle) {
                        valueToHandle = data[col];
                    }
                }

                // apply transformers
                if (map.transform && map.transform.length > 0) {
                    for (const transformer of map.transform.filter(t => t.direction === "toHerp" || t.direction === "both")) {
                        valueToHandle = await transform(this.herp, transformer, {direction: "toHerp", service: this.service, mandatory: !!map.mandatory}, valueToHandle, _.get(output, map.herp), data);
                    }
                }

                // set value when successfully resolved
                if (valueToHandle) {
                    _.set(output, map.herp, valueToHandle);
                }
            }
            
            const out = await herp.updateOrCreate(this.herp, this.table, output);
            // Update herp hash
            if (out && this.hashTableModel) {
                await this.hashTable.hasHerpChanged(this.hashTableModel, id.toString(), out);
            }
            
            return output;
        } catch (e) {
            throw e;
        }
    }

    /**
     * Adds the sync instance to the sync queue
     * @returns 
     */
    public async syncAllToHerpEnqueue(): Promise<any> {
        if (this._status && this._status.status === "busy") {
            return this._status;
        }


        if (!this.table.sync.toHerp) {
            return;
        }
        const toHerp = this.table.sync.toHerp;
        const countResult = await this.service.query<[{COUNT: number}]>(toHerp.sources.main.count);
        const numberOfElements = countResult ? countResult[0].COUNT : 0;

        this._status = {
            ...this._status,
            numberOfElements,
            processedElements: 0,
            donePercentage: 0,
            status: "idle",
        }

        return this._status;
    }

    /**
     * Sends complete table from the firebird to herp and syncs existing data
     *
     * @return {*}  {Promise<any>}
     * @memberof FirebirdAdapter
     */
    public async syncAllToHerpStart(): Promise<any> {
        if (this._status && this._status.status === "busy") {
            return this._status;
        }

        if (!this.table.sync.toHerp) {
            return;
        }
        const toHerp = this.table.sync.toHerp;
        const countResult = await this.service.query<[{COUNT: number}]>(toHerp.sources.main.count);
        const numberOfElements = countResult ? countResult[0].COUNT : 0;

        this._status = {
            ...this._status,
            numberOfElements,
            processedElements: 0,
            donePercentage: 0,
            status: "busy",
            syncStart: new Date(),
        }


        const run = async () => {
            console.log(`Start complete syncing of ${this.table.name}`);
            const batch = 200;
            let skip = 0;
            let batchNr = 1;
            let run = true;
            let rowNr = 0;

            while (run) {
                console.log("Sync Batch", batchNr);
    
                try {
                    const query = toHerp.sources.main.all.replace("%skip%", skip.toString()).replace("%limit%", batch.toString());
                    const result = await this.service.query<{[key: string]: unknown}[]>(query);
                    if (!result) {
                        return;
                    }

                    dataLoop:
                    for (const data of result) {
                        // Update stats
                        rowNr++;
                        this._status.processedElements = rowNr;
                        this._status.donePercentage = Math.round(rowNr / numberOfElements * 100);
                        this._status.duration =  Math.round((new Date().getTime() - (this._status?.syncStart ? this._status.syncStart : new Date()).getTime()) / 1000 / 60 * 10) / 10;
                        
                        const id = String(data[toHerp.keys.column]);
                        if (this.hashTableModel && !(await this.hashTable.hasTableChanged(this.hashTableModel, id, data))) {
                            continue;
                        }
    
                        let output = {};
            
                        for (const map of toHerp.mapping) {
                            let valueToHandle;

                            
                            // try to find existing columns
                            const columns = [map.column, ...map.fallbackColumns ? map.fallbackColumns : []];
                            for (const col of columns) {
                                if (data[col] && !valueToHandle) {
                                    valueToHandle = data[col];
                                }
                            }
    
                            // apply transformers
                            if (map.transform && map.transform.length > 0) {
                                for (const transformer of map.transform.filter(t => t.direction === "toHerp" || t.direction === "both")) {
                                    try {
                                        valueToHandle = await transform(this.herp, transformer, {direction: "toHerp", service: this.service, mandatory: !!map.mandatory}, valueToHandle, _.get(output, map.herp), data);
                                    } catch (e: any) {
                                        console.log("Transformer Error", e.message, transformer.type, valueToHandle, "should transform and set to:", output);
                                        continue dataLoop;
                                    }
                                }
                            }

                            // set value when successfully resolved
                            if (valueToHandle) {
                                _.set(output, map.herp, valueToHandle);
                            }
                        }
    
                        // check mandatory fields
                        for (const map of toHerp.mapping.filter(map => map.mandatory)) {
                            if (!_.has(output, map.herp)) {
                                console.log(`Mandatory field ${map.herp} is missing. Data looks like:`, output);
                                continue dataLoop;
                            }
                        }
                        
                        const out = await herp.updateOrCreate(this.herp, this.table, output);
                        // Update herp hash
                        if (out && this.hashTableModel) {
                            await this.hashTable.hasHerpChanged(this.hashTableModel, id.toString(), out);
                        }
                    }
    
                    // stop loop when at the end
                    if (result && result.length < batch) {
                        run = false;
                        console.log("Done Syncing");
                        this._status.status = "done";
                        this._status.syncEnd = new Date();
                        this._status.duration = this._status.syncStart ? Math.round((new Date().getTime() - this._status.syncStart.getTime()) / 1000 / 60 * 10) / 10 : 0;
                    }
                } catch (e: any) {
                    console.log("Error on syncing", e);
                    this._status.error = e.message;
                    this._status.status = "error";
                    run = false;
                }
                
                batchNr++;
                skip += batch;
            }
        };

        run();

        return this._status;
    }

    /**
     * Returns the status of a running sync
     * @returns 
     */
    public status() {
        return this._status;
    }


    public async syncItemToTable(newData: IValues) {
        if (!this.table.sync.fromHerp) {
            return;
        }
        const fromHerp = this.table.sync.fromHerp;
        const id = String(_.get(newData, fromHerp.keys.herp));

       if (this.hashTableModel && !(await this.hashTable.hasHerpChanged(this.hashTableModel, id, newData))) {
            return;
       }

        // check if content exists in the database
        console.log("Replace", id, "in", fromHerp.destination.exists.replace("%id%", id));
        const result = await this.service.query<Array<{[key: string]: unknown}>>(fromHerp.destination.exists.replace("%id%", id));

        if (result && result.length === 0) {
            // create
            let fieldObject: {[key: string]: unknown} = { ...fromHerp.defaultData ? fromHerp.defaultData : {}};

            for (const map of fromHerp.mapping) {
                let value = _.get(newData, map.herp);
                if (value) {
                    // apply transformers
                    if (map.transform && map.transform.length > 0) {
                        for (const transformer of map.transform.filter(t => t.direction === "toTable" || t.direction === "both")) {
                            value = await transform(this.herp, transformer, {direction: "toTable", service: this.service, mandatory: !!map.mandatory}, value, fieldObject[map.column], newData);
                        }
                    }

                   fieldObject[map.column] = value;
                }
            }

            // SyncID is empty => how to handle this?

            const params = Object.entries(fieldObject).map(([, value]) => value);

            const query = fromHerp.destination.insert.replace("%fields%", Object.keys(fieldObject).join(", ")).replace("%fieldValues%", Object.keys(fieldObject).map(() => "?").join(", "));
            await this.service.query(query, params);
        }
        
        if (result && result.length === 1) {
            // update
            let fields: Array<string> = [];
            let params: Array<unknown> = [];
    
            for (const map of fromHerp.mapping) {
                let value = _.get(newData, map.herp);
                if (value) {

                     // apply transformers
                     if (map.transform && map.transform.length > 0) {
                        for (const transformer of map.transform.filter(t => t.direction === "toTable" || t.direction === "both")) {
                            value = await transform(this.herp, transformer, {direction: "toTable", service: this.service, mandatory: !!map.mandatory}, value, value, newData);
                        }
                    }

                    fields.push(map.column + "=" + (map.sqlCommand ? map.sqlCommand : "?"));
                    params.push(value);
                }
            }

            const query = fromHerp.destination.update.replace("%fields%", fields.join(", ")).replace("%id%", id);
            await this.service.query(query, params);
        }

        if (this.table.sync.toHerp) {
            const toHerp = this.table.sync.toHerp;
            const reResult = await this.service.query<{[key: string]: unknown}[]>(toHerp.sources.main.id.replace("%id%", id.toString()));

            if (reResult && reResult.length === 1 && this.hashTableModel) {
                await this.hashTable.hasTableChanged(this.hashTableModel, id, reResult[0]);
            }
        }
    }

}