import type Mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import MongoAdapter from "../../adapters/MongoAdapter.js";

/** The native store handles a `databaseScript` receives next to the main database. */
export interface IDatabaseScriptStores {
    /** The versions store (version snapshots); undefined when it is not connected. */
    versions?: Mongoose.mongo.Db;
}

type DatabaseScript = (db: Mongoose.mongo.Db, stores: IDatabaseScriptStores) => Promise<unknown>;

/**
 * Runs a `databaseScript` module (see MongoMigrationAdapter.databaseScript): imports the file and
 * awaits its default export with the main database and the native handles of the other stores. The
 * stores are built here, in one place, so every caller hands a script the same contract.
 *
 * @param scriptPath the resolved path of the script file
 * @param db the main database
 * @returns what the script returns (the migration executor ignores it)
 * @throws when the module has no default export function, or the script throws
 */
export async function runDatabaseScript(scriptPath: string, db: Mongoose.mongo.Db): Promise<unknown> {
    const module = await import(pathToFileURL(scriptPath).href) as { default?: unknown };
    if (typeof module.default !== "function") {
        throw new Error(`databaseScript ${scriptPath} has no default export function`);
    }
    // Typed explicitly: a value narrowed to Function would return `any` when called.
    const script = module.default as DatabaseScript;
    const stores: IDatabaseScriptStores = { versions: MongoAdapter.getInstance().getNativeDb("versions") };
    return await script(db, stores);
}
