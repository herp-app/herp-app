import type { IDataConfiguration } from "./serverconfig/index.js";
import * as Mongoose from "mongoose";
import { consoleLog } from "./system/utils/helper.js";

export let connections = {
    patch: null,
    default: null,
};

export interface IDatabase {
}

export async function init(config: IDataConfiguration): Promise<IDatabase> {
    return new Promise(async (resolve, reject) => {
        (<any>Mongoose).Promise = Promise;
        
        connections.default = Mongoose.connection;
        connections.patch = Mongoose.connection;
        
        connections.default .on("error", () => {
            consoleLog(`Unable to connect to main database: ${config.main}`);
        });
        
        connections.default .once("open", () => {
            consoleLog(`Connected to main database: ${config.main}`);
        });
        

        // connect to default, main database
        connections.default = await Mongoose.connect(config.main);
    
        // Connect to patch database
        const versionConnection: string = config.versions || config.main;
        connections.patch = await Mongoose.createConnection(versionConnection);
        
        connections.patch .on("error", () => {
            consoleLog(`Unable to connect to versions database: ${versionConnection}`);
        });

        connections.patch.once("open", () => {
            consoleLog(`Connected to versions databaseeee: ${versionConnection}`);
        });

    
        resolve({
        });
    });
    
}
