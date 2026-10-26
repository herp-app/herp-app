import type { ICounterState } from "herp-types";
import * as Fs from "node:fs";
import * as Path from "node:path";
import * as Yaml from "js-yaml";
import MongoAdapter from "../adapters/MongoAdapter.js";
import ConfigurationDAO from "../system/configurations/ConfigurationDAO.js";
import { COUNTER_COLLECTION } from "../system/counters/CounterService.js";
import { consoleError, consoleLog } from "../system/utils/helper.js";

/**
 * @file Writes the counters of `_herp_counters` back into an `indexes.yml` in the format the former
 * IndexProvider read — what a core older than the counters move needs after a rollback, or it
 * would start every counter at 0. Only connects to the database (no full boot, so no migration
 * and no counter import runs).
 *
 *   pnpm --filter api export-counters                      → <configurations>/indexes.yml
 *   pnpm --filter api export-counters -- --out=/tmp/indexes.yml
 */

/** The cron expressions the former IndexService ran, per counter period. */
const PERIOD_TO_RESET: Record<string, string> = {
    day: "0 0 * * *",
    week: "0 0 * * 1",
    month: "0 0 1 * *",
    year: "0 0 1 1 *",
};

function outPathOf(argv: Array<string>): string {
    const out = argv.find((arg) => arg.startsWith("--out="))?.slice("--out=".length);
    return out ? Path.resolve(out) : Path.join(ConfigurationDAO.getInstance().configurationDir, "indexes.yml");
}

async function main(): Promise<void> {
    const target = outPathOf(process.argv.slice(2));
    await MongoAdapter.getInstance().init();
    // The periods live in the counter definitions (yml); read them without booting the system.
    await ConfigurationDAO.getInstance().loadConfigurations();
    const definitions = await ConfigurationDAO.getInstance().getAll("counter");
    const periodOf = new Map(definitions.map((definition) => [String(definition.name), definition.period]));

    const states = await MongoAdapter.getInstance().getNativeDb()
        .collection<ICounterState>(COUNTER_COLLECTION).find({}).sort({ _id: 1 }).toArray();
    const legacy: Record<string, { name: string; value: number; reset?: string }> = {};
    for (const state of states) {
        const reset = PERIOD_TO_RESET[String(periodOf.get(state._id) ?? "")];
        legacy[state._id] = { name: state._id, value: state.value, ...(reset ? { reset } : {}) };
    }

    if (Fs.existsSync(target)) {
        consoleError(`${target} exists already — move it away first, nothing was written.`);
        process.exit(1);
    }
    Fs.writeFileSync(target, Yaml.dump(legacy));
    consoleLog(`Wrote ${states.length} counter(s) to ${target}.`);
    process.exit(0);
}

main().catch((error: unknown) => {
    consoleError("export-counters failed", error);
    process.exit(1);
});
