import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";
import type { IConfigKeyRule } from "../configTypes/keyRules.js";

/**
 * @file Counter as a registered configuration type: `ensureCounter` /
 * `removeCounter` write `<bundle>/counters/<name>.counter.yml`, a capture ships a bundle's counters
 * right after its workflows and an app may deliver one. A counter of a feature is filed below the
 * folder of that feature (`<bundle>/features/<feature name>/counters/`) when it is created. An
 * update leaves a file where it lies. Linkable, capture position and folder come
 * from its herp-types CONFIG_TYPES row. Not resolvable (linkable false): a counter is addressed by
 * its name (`{{index(name)}}`, the counter admin api), never by its hid, and nothing reads one by
 * hid — a resolvable counter needs a lookup by hid and a consumer first. Never reloaded: CounterService
 * reads the definitions from the configuration snapshot on every call (lifecycle slot `counter`).
 * Names are global, so a delivery may not define a name another bundle defines (`nameScope`), nor
 * one that already holds numbers in `_herp_counters` while its own bundle does not define it (the
 * runtime's `namesInUse`). Such a name would silently share the operator's numbering and impose
 * its period, start and kind on it.
 * A hand-written counter yml loses its comments on its first write through ensureCounter. This is
 * accepted. Its key order stays. Pure: the schema class and CounterService are reached lazily.
 */

/**
 * A setting of the counter (period, start, kind): a create writes every value but a cleared one
 * (null or ""), an update deletes the key for a cleared value, so CounterService's default applies
 * again (no period: never resets; no start: 1; no kind: serial).
 */
function setting(key: string): IConfigKeyRule {
    return { key, onCreate: "nullOrEmptyString", keepEmpty: "nullOrEmptyString" };
}

export const counterConfigType = defineConfigType({
    info: configTypeInfo("counter"),
    noun: "counter", nounCapitalized: "Counter",
    schema: async () => (await import("./CounterSchema.js")).default,
    runtime: async () => {
        const { default: CounterService } = await import("./CounterService.js");
        return {
            // Never asked: the type is not linkable, a counter is addressed by its name.
            getById: () => undefined,
            // A counter exists from its first draw on, without any yml definition.
            namesInUse: () => CounterService.getInstance().namesInUse(),
        };
    },
    lifecycle: { slot: "counter" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["name", "type"], nameScope: "global",
        keys: [
            // ICounterDefinition's order.
            setting("period"), setting("start"), setting("kind"),
            // An update writes it when a migration sends it. A create never does, as for every soft-deleted type.
            { key: "deleted", onCreate: "omit", param: false },
        ],
        remove: "soft", changeKind: "keys",
    },
});
