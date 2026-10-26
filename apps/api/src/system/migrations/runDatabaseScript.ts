import type Mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import CounterService, { type ICounterScriptApi } from "../counters/CounterService.js";

/**
 * @file Runs a data migration's `databaseScript` module with the main database, the native handles
 * of the other stores and the core helpers a script may use instead of importing core code.
 */

/** The native store handles a `databaseScript` receives next to the main database. */
export interface IDatabaseScriptStores {
    /** The versions store (version snapshots); undefined when it is not connected. */
    versions?: Mongoose.mongo.Db;
}

/** The core apis a `databaseScript` receives as its third argument. */
export interface IDatabaseScriptHelpers {
    /** The counters behind `{{index(…)}}` (draw, read, set, raise). */
    counters: ICounterScriptApi;
}

type DatabaseScript = (db: Mongoose.mongo.Db, stores: IDatabaseScriptStores, helpers: IDatabaseScriptHelpers) => Promise<unknown>;

/**
 * Runs a `databaseScript` module (see MongoMigrationAdapter.databaseScript): imports the file and
 * awaits its default export with the main database, the native handles of the other stores and
 * the core helpers. They are built here, in one place, so every caller hands a script the same
 * contract.
 *
 * @param scriptPath the resolved path of the script file
 * @param db the main database
 * @returns what the script returns (the migration executor ignores it)
 * @throws when the module has no default export function, or the script throws
 */
export async function runDatabaseScript(scriptPath: string, db: Mongoose.mongo.Db): Promise<unknown> {
    // The query makes every run load the file as it is on disk: ESM caches a module by its URL,
    // so a script already imported by this process (a boot, an earlier on-demand run) would
    // otherwise run its stale copy. The script's own imports keep their plain URLs and stay shared.
    const module = await import(`${pathToFileURL(scriptPath).href}?run=${Date.now()}`) as { default?: unknown };
    if (typeof module.default !== "function") {
        throw new Error(`databaseScript ${scriptPath} has no default export function`);
    }
    // Typed explicitly: a value narrowed to Function would return `any` when called.
    const script = module.default as DatabaseScript;
    const stores: IDatabaseScriptStores = { versions: MongoAdapter.getInstance().getNativeDb("versions") };
    const helpers: IDatabaseScriptHelpers = { counters: CounterService.getInstance().scriptApi() };
    return await script(db, stores, helpers);
}
