import type { CounterPeriod } from "herp-types";
import * as Fs from "node:fs";
import * as Path from "node:path";
import * as Yaml from "js-yaml";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import type { ICounterState } from "herp-types";
import CounterService, { COUNTER_COLLECTION } from "./CounterService.js";
import { periodKeyOf } from "./periodKey.js";

/**
 * @file One-time move of the counters out of `<configDir>/indexes.yml` (written by the former
 * IndexProvider) into `_herp_counters`. Runs at every boot while the file exists, before the boot
 * migrations draw any number, and renames the file once its values are in the database.
 */

/** The file the former IndexProvider wrote, relative to the configuration directory. */
const LEGACY_FILE = "indexes.yml";

/** What the former IndexProvider stored per counter. */
interface ILegacyIndex {
    name?: string;
    value?: number;
    reset?: string;
}

/** A former reset cron that maps onto a counter period — the import checks its definition later. */
export interface ILegacyReset {
    name: string;
    reset: string;
    period?: CounterPeriod;
}

/** The cron expressions the former IndexService used, mapped onto counter periods. */
const RESET_TO_PERIOD: Record<string, CounterPeriod> = {
    "0 0 * * *": "day",
    "0 0 * * 1": "week",
    "0 0 1 * *": "month",
    "0 0 1 1 *": "year",
};

/**
 * Moves the values of `indexes.yml` into `_herp_counters`, then renames the file to
 * `indexes.yml.imported` (no longer `*.yml`, so neither the configuration loader nor a second
 * import reads it). `$max` never lowers a value, so a rerun — or a database that already counted
 * further — is harmless.
 *
 * A counter whose former reset maps onto a period gets the key of the current period, so its
 * first draw continues the running period instead of starting again at 1. Whether a yml
 * definition with that period exists can only be checked once the configurations are loaded
 * (`reportLegacyResets`).
 *
 * @returns the former resets, for `reportLegacyResets`
 */
export async function importLegacyIndexes(): Promise<Array<ILegacyReset>> {
    const file = Path.join(ConfigurationDAO.getInstance().configurationDir, LEGACY_FILE);
    if (!Fs.existsSync(file)) {
        return [];
    }
    const parsed = Yaml.load(Fs.readFileSync(file, "utf8")) as Record<string, ILegacyIndex> | null | undefined;
    const entries = Object.entries(parsed ?? {});
    const collection = MongoAdapter.getInstance().getNativeDb().collection<ICounterState>(COUNTER_COLLECTION);
    const now = new Date();
    const resets: Array<ILegacyReset> = [];
    const imported: Array<string> = [];

    for (const [key, entry] of entries) {
        const name = typeof entry?.name === "string" && entry.name.length > 0 ? entry.name : key;
        const value = Number(entry?.value ?? 0);
        if (!Number.isFinite(value) || value < 0) { continue; }
        const raised = await CounterService.getInstance().raise(name, Math.floor(value));
        imported.push(`${name}=${raised}`);

        if (typeof entry?.reset === "string" && entry.reset.trim().length > 0) {
            const reset = entry.reset.trim();
            const period = RESET_TO_PERIOD[reset];
            resets.push({ name, reset, period });
            const periodKey = periodKeyOf(period, now);
            if (periodKey !== null) {
                // `periodKey: null` matches a missing key too: an earlier import already set it.
                await collection.updateOne({ _id: name, periodKey: null }, { $set: { periodKey } });
            }
        }
    }

    const target = Fs.existsSync(`${file}.imported`) ? `${file}.imported-${now.getTime()}` : `${file}.imported`;
    Fs.renameSync(file, target);
    SystemLogMessageService.getInstance().log({
        message: `Counters moved from ${LEGACY_FILE} into the database (${imported.join(", ") || "none"}); the file was renamed to ${Path.basename(target)} and can be deleted.`,
        variant: "info",
        source: "server",
        category: "administration",
    });
    return resets;
}

/**
 * Logs every former reset that no yml definition carries over: without a definition with a period
 * the counter no longer starts again at 1. Call after the configurations are loaded.
 */
export async function reportLegacyResets(resets: Array<ILegacyReset>): Promise<void> {
    if (resets.length === 0) { return; }
    const definitions = await CounterService.getInstance().getDefinitions();
    for (const { name, reset, period } of resets) {
        const definition = definitions.get(name);
        if (period !== undefined && definition?.period === period) { continue; }
        const advice = period !== undefined
            ? `add counters/${name}.counter.yml (type: counter, name: ${name}, period: ${period}) to its bundle`
            : `"${reset}" maps onto no period (day, week, month, year) — add counters/${name}.counter.yml with the period that fits`;
        SystemLogMessageService.getInstance().log({
            message: `Counter "${name}" was reset by the cron "${reset}" in indexes.yml, which no longer runs — ${advice}; until then it keeps counting.`,
            variant: "error",
            source: "server",
            category: "administration",
        });
    }
}
