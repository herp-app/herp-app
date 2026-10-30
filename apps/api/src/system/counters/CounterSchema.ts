import { COUNTER_KINDS, COUNTER_PERIODS } from "herp-types";
import type { ISchema } from "../schemas/ISchema.js";
import Schema from "../schemas/Schema.js";

/**
 * @file Schema of `counter` configurations (`<bundle>/counters/<name>.counter.yml`): the keys
 * CounterService reads from a definition. It validates a counter an app delivers and lets the
 * migration layer know the type (Q3); CounterService keeps reading the definitions from the
 * configuration snapshot per call and checks them itself, so nothing builds a counter at load.
 * Self-contained (inline field definitions, no FieldService lookups) like ListSchema: counters
 * belong to the database phase of the boot, before the field registry.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** `{ day: "day", … }`: an enumeration's items, keyed and labelled by the stored value. */
function itemsOf(values: ReadonlyArray<string>): Record<string, string> {
    return Object.fromEntries(values.map((value) => [value, value]));
}

export default class CounterSchema extends Schema {

    constructor() {
        super("Counter");

        this.load({
            type: { type: "field", fieldType: "string", bundle: BUNDLE, name: "type", label: "Type" },
            bundle: { type: "field", fieldType: "string", bundle: BUNDLE, name: "bundle", label: "Bundle" },
            // Global: `{{index(name)}}` carries no bundle (ICounterDefinition).
            name: { type: "field", fieldType: "string", bundle: BUNDLE, name: "name", label: "Name" },
            label: { type: "field", fieldType: "string", bundle: BUNDLE, name: "label", label: "Label", optional: true },
            period: {
                type: "field", fieldType: "enumeration", bundle: BUNDLE, name: "period", label: "Period", optional: true,
                description: "Starts again at 1 when this period changes; none = never resets", items: itemsOf(COUNTER_PERIODS),
            },
            start: {
                type: "field", fieldType: "number", bundle: BUNDLE, name: "start", label: "Start", optional: true,
                description: "First value of a counter that does not exist yet", options: { min: 1 },
            },
            kind: {
                type: "field", fieldType: "enumeration", bundle: BUNDLE, name: "kind", label: "Kind", optional: true,
                description: "serial values identify records and are never renumbered; weight values only order them", items: itemsOf(COUNTER_KINDS),
            },
        } as unknown as ISchema);
    }
}
