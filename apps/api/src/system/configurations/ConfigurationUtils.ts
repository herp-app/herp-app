import type { IValues } from "../fields/BaseCollection.js";
import BaseCollection from "../fields/BaseCollection.js";
import Schema from "../schemas/Schema.js";
import _ from 'lodash';
import ConfigurationDAO from "./ConfigurationDAO.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import { errorMessage } from "../utils/errorMessage.js";
import { consoleLog } from "../utils/helper.js";

/**
 * @file Helpers the config services share: rebuilding a registry from the files (it keeps the old
 * contents when it fails), and taking one loaded configuration into a registry (setConfiguration).
 * setConfiguration replaces a system-seeded record it overrides and writes the file back only for
 * what the schema generated, never for a default. A configuration is the server's own record,
 * loaded from its files, so the records it embeds may be staged in the Resolver cache
 * (`primeResolver`; every config schema hands the build options on). The entity schema needs this:
 * its content schema resolves a field defined inline in the entity through that stage. A file is a
 * write, so the preparation pass of its schema runs before the first build (no counter is drawn).
 * A configuration that does not build is left out of the registry. The system log gets one entry
 * that names it, also when only the write back of its file failed.
 */

/**
 * Rebuild an app's registry from the configuration files, as if the process had just booted.
 *
 * Every config service fills its array once, in `init()`, and nothing re-reads the yml tree
 * afterwards — which is fine for the designers, because they update their own array by hand next to
 * the migration they write. It is not fine for anything that only writes files: an app
 * installation, or an operator editing a yml. Those need this.
 *
 * Two things make it more than "clear it and call init() again". The system-seeded configurations
 * are pushed unconditionally by every `init()`, so without emptying the array first each of them
 * would be present twice, with the same hid. And an `init()` may throw — FieldService gives up on
 * unresolvable dependencies — which would leave the registry not stale but *empty*, and an empty
 * registry is far worse than an outdated one. So the previous contents are kept until the rebuild
 * has succeeded, and put back if it has not.
 *
 * The arrays are emptied in place rather than replaced: callers hold the same array instance for the
 * lifetime of the process.
 */
export async function rebuildRegistry(registries: Array<Array<unknown>>, init: () => Promise<void>): Promise<void> {
    const previous = registries.map((registry) => [...registry]);

    const restore = () => {
        registries.forEach((registry, index) => {
            registry.length = 0;
            registry.push(...previous[index]);
        });
    };

    for (const registry of registries) {
        registry.length = 0;
    }

    try {
        await init();
    } catch (e) {
        restore();
        throw e;
    }
}

/** The configuration with the existing item's protected field values forced back in. */
function withProtectedValues<T extends IValues>(configuration: T, existing: BaseCollection): T {
    const protectedValues = _.pick(existing.values, existing.schema.getProtectedFields());
    return { ...configuration, ...protectedValues };
}

export async function setConfiguration<T extends IValues, S extends Schema,  O extends BaseCollection>(configuration: T, schema: S, list: Array<O>, matcher: (item: O) => boolean): Promise<O> {
    let outputConfiguration = configuration;
    // Whether the registry took the configuration. A failure after that is a failed write back.
    let held = false;

    // validate data with the configuration's schema; the records a configuration embeds may be staged
    // (see primeResolver): an entity's inline field is resolved through it when its content schema is built
    try {
        // When the schema generated something the file lacks (a missing _hid, say), the file is
        // written back. Defaults are not: they stay the schema's, so a key the file does not set
        // (or a designer cleared) keeps falling back to the current default instead of being
        // pinned to it. Built first, so the running configuration carries the same generated hid.
        // This first build sees the records the file embeds, so it is the one that stages them.
        // A file is a write too: its preparation pass runs first (a dateRange without a zone gets
        // the zone of the default tenant), and what it adds is written back like a generated hid.
        const prepared = await schema.prepare(configuration);
        const persistable = schema.build(configuration, undefined, { applyDefaults: false, primeResolver: true, prepared }).values as T;
        const saveBack = !_.isEqual(configuration, persistable);
        const output = schema.build(persistable, undefined, { primeResolver: true }) as O;
        outputConfiguration = output.values as T;


        const existingArrayIndex = list.findIndex(matcher);

        if (existingArrayIndex >= 0) {
            // A configuration file REPLACES the system-seeded configuration it overrides. Building it
            // as an update onto the seed merged the two instead — list items by index and document
            // keys kept from the old value — so a seed placement's `condition` leaked into the
            // file's placement at the same index (the Home dashboard's greeting hour range landed
            // on the first slot of an installation's own layout). Built fresh instead; only the
            // seed's protected fields (type, bundle, name, …) survive.
            const existing = list[existingArrayIndex];
            list[existingArrayIndex] = existing.schema.build(withProtectedValues(outputConfiguration, existing), undefined, { primeResolver: true }) as O;
            held = true;
            if (saveBack) {
                await ConfigurationDAO.getInstance().set(existing.schema.build(withProtectedValues(persistable, existing), undefined, { applyDefaults: false }).values);
            }
            return list[existingArrayIndex];
        } else {
            list.push(output);
            held = true;
            if (saveBack) {
                await ConfigurationDAO.getInstance().set(persistable);
            }
            return output;
        }
    } catch (e) {
        consoleLog(`The configuration ${outputConfiguration.name} is not valid`, e);
        reportLoadFailure(configuration, schema, e, held);
    }
}

/**
 * Tells the admin that the load of a configuration failed, the way FieldService reports a field it
 * refuses. The console line prints nothing when console logging is off. The entry names the
 * document as its file holds it: type, name, bundle and the error. A configuration that does not
 * build is left out of its registry. One the registry took already is loaded, and only its file
 * was not written back. A reload runs the load again, so it writes the entry again while the
 * failure stays.
 *
 * @param held whether the registry took the configuration before the failure
 */
function reportLoadFailure(configuration: IValues, schema: Schema, error: unknown, held: boolean): void {
    const type = String(configuration.type ?? schema.name);
    const name = String(configuration.name ?? configuration._hid ?? "");
    const hasBundle = configuration.bundle !== undefined && configuration.bundle !== null;
    const document = `The ${type} "${name}"${hasBundle ? ` of the bundle ${String(configuration.bundle)}` : ""}`;
    SystemLogMessageService.getInstance().log({
        message: `${document} ${held ? "is loaded, but its file was not written back" : "is not loaded"}: ${errorMessage(error)}`,
        variant: "error",
        source: "server",
        category: "administration",
        readableOnUi: false,
    });
}