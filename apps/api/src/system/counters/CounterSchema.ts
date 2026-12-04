import { COUNTER_KINDS, COUNTER_PERIODS, FEATURE_KEY } from "herp-types";
import { FEATURE_HID } from "../configTypes/keyRules.js";
import type BaseCollection from "../fields/BaseCollection.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { ISchema, ISchemaValidationOptions } from "../schemas/ISchema.js";
import Schema from "../schemas/Schema.js";
import ValidationError, { ValidationErrorType } from "../schemas/ValidationError.js";

/**
 * @file Schema of `counter` configurations (`<bundle>/counters/<name>.counter.yml`): the keys
 * CounterService reads from a definition. It validates a counter an app delivers and lets the
 * migration layer know the type. CounterService keeps reading the definitions from the
 * configuration snapshot per call and checks them itself, so nothing builds a counter at load.
 * Self-contained (inline field definitions, no FieldService lookups) like ListSchema: counters
 * belong to the database phase of the boot, before the field registry.
 *
 * A counter of a bundle names the feature it belongs to in the key `feature`. The other schemas
 * attach the system reference field for it. This one may not look a field up, so it declares the
 * key inline as a plain text, the way it declares `bundle`. A text takes any text, so the build
 * checks the shape of the value itself: the whole hid of a feature, as the writers take it. The
 * pattern is the one of the writers (keyRules.FEATURE_HID). keyRules is a pure file: it boots no
 * service and looks no field up.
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
            // The feature of its bundle a counter belongs to. A counter of the core holds no such key.
            feature: { type: "field", fieldType: "string", bundle: BUNDLE, name: FEATURE_KEY, label: "Feature", optional: true },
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

    /**
     * Builds a counter and refuses a `feature` that is no hid of a feature. An empty value is
     * taken: for the writers it means a counter of the core of its bundle.
     */
    build(data: IValues, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): BaseCollection {
        const counter = super.build(data, dataBeforeUpdate, options);
        const feature: unknown = counter.values.feature;
        if (typeof feature === "string" && feature !== "" && !FEATURE_HID.test(feature)) {
            throw new ValidationError({
                path: [FEATURE_KEY],
                message: `The value "${feature}" is not the hid of a feature (expected Feature.<24 lower-case hex characters>)`,
                type: ValidationErrorType.general,
                value: feature,
                schemaName: this.name,
            });
        }
        return counter;
    }
}
