import HerpService from "herp-service";
import Adapter from "../adapter/Adapter.js";
import AdapterTable from "../adapterTable/AdapterTable.js";
import HashTable from "./HashTable.js";
import type { IConfiguration } from "../index.js";
import adapterFactory from "../adapter/adapterFactory.js";
import Fs from 'fs';
import Path from 'path';
import yaml from 'js-yaml';
import adapterTableFactory from "../adapterTable/adapterTableFactory.js";
import type { ISyncTable } from "../interfaces/interfaces.js";
import { fileURLToPath } from "node:url";

export interface ISyncTableStatus {
    name: string;
    numberOfElements: number;
    processedElements: number;
    donePercentage: number;
    status: "idle" | "busy" | "done" | "error";
    error?: string;
    syncStart?: Date;
    syncEnd?: Date;
    duration?: number;
};


export default class Sync {
    private _adapters: Array<Adapter> = [];
    private _tables: Array<AdapterTable> = [];
    private _service: HerpService<IConfiguration>;
    private _hashTable: HashTable;

    private _syncQueue: Array<ISyncTableStatus> = [];

    constructor(service: HerpService<IConfiguration>) {
        this._service = service;
        this._hashTable = new HashTable(service);
    }

    public async init() {
        // Init HashTables

        await this._hashTable.init();

        // Load Adapters
        const config = this._service.configuration.get().service;
        for (const serviceConfig of config.services) {
            const adapter = adapterFactory(serviceConfig, this._service);
            adapter.install();
            this._adapters.push(adapter);
        }

        
        // loading sync files
        const __filename = fileURLToPath(import.meta.url);
        const __dirname  = Path.dirname(__filename);
        const path = Path.dirname(this._service.options?.configurationPath ?? Path.join(__dirname, "..", "..", `configuration`));
        const fileFormats = ["yml", "yaml"];
        try {

            const filesFullPaths = await Fs.promises.readdir(path, { withFileTypes: true });
            const files = filesFullPaths.filter((fileName) => {
                const isFile = fileName.isFile();
                const formatCorrect = fileFormats.includes(Path.parse(fileName.name).ext.substring(1));

                return isFile && formatCorrect;
            })
            files.forEach(file => {
                const doc = yaml.load(Fs.readFileSync(Path.join(path, file.name), 'utf8'));
                this._tables.push(adapterTableFactory(doc as ISyncTable, this._adapters, this._hashTable, this._service));
            });

            // Order all tables by syncOrder property
            this._tables = this._tables.sort((a, b) => a.syncOrder - b.syncOrder);
        } catch (e) {
            console.log("Error reading config files", e);
        }


        // initiate the syncing procedure
        for (const table of this._tables) {
            await table.init();
        }
    }



    public async syncAll(onFinish?: () => void) {
        // Enqueue all tables
        for (const service of this._tables) {
            const stats = await service.syncAllToHerpEnqueue();
            this._syncQueue.push(stats);
        }

        // start each one by one
        let currentRunning = 0;
        this._tables[currentRunning].syncAllToHerpStart();
        
        const checkNext = () => {
            const stat = this._tables[currentRunning].status();
            if (stat.status === "done") {
                currentRunning++;
                if (currentRunning < this._syncQueue.length) {
                    this._tables[currentRunning].syncAllToHerpStart();
                }
            }

            if (currentRunning < this._syncQueue.length) {
                setTimeout(() => checkNext(), 2000);
            }
            if (currentRunning >= this._syncQueue.length && onFinish) {
                onFinish();
            }
        }

        checkNext();

        return this._syncQueue;
    }

    public async syncByTable(name: string) {
        const service = this._tables.find(s => s.name === name);
        if (service) {
            await service.syncAllToHerpEnqueue();
            const status = await service.syncAllToHerpStart();

            return status;
        }

        throw new Error(`Table ${name} does not exist`);
    }



    public async statusByTable(name: string) {
        const service = this._tables.find(s => s.name === name);
        if (service) {
            const status = await service.status();

            return status;
        }   
    }

    public async status() {
        this._syncQueue = [];

        for (const service of this._tables) {
            const stats = await service.status();
            this._syncQueue.push(stats);
        }

        return this._syncQueue;
    }


    /**
     * clearing the hashTable to resync every item
     */
    public async clearCache() {
        console.log("ok", this._hashTable.models.values());
        await Promise.all(
            Array.from(this._hashTable.models.values()).map(model =>
                model.update(
                    { herp: null, table: null }, // Werte auf NULL setzen
                    { where: {} }                // Alle Zeilen
                )
            )
        );
    }
}