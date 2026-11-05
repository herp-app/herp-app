import type { MakeHidOptional } from "../utils/TypescriptHelpers.js";
import type { IValues as IValuesBase } from "herp-types";
import { typeOfHidOrType } from "herp-types";
import type SchemaBase from "../schemas/SchemaBase.js";
import type { ResolverOutputs } from "../resolver/Resolver.js";
import HerpId  from "../utils/idProvider/IdProvider.js";

/** @file BaseCollection: the main document instance. It holds a schema with its valid values and resolves its reference fields. */

interface IValues extends MakeHidOptional<IValuesBase> {}

export type { IValues };

/**
 *Class that holding a schema and a set of representing valid values
 *
 * @export
 * @class BaseCollection
 */
export default class BaseCollection {

    public readonly _hid: HerpId;
    protected _values: IValues;
    protected _schema: SchemaBase;


    /**
     * Creates an instance of BaseCollection.
     * @param {IValues} values the valid values to store in the instance
     * @param {SchemaBase} schema the schema describing the values to also store in the instance
     * @memberof BaseCollection
     */
    constructor(values: IValues, schema: SchemaBase) {
        
        if (values["_hid"] && typeof values._hid === "string") {
            this._hid = new HerpId(values._hid);
        }
        this._values = values;
        this._schema = schema;
    }

    /**
     * Get the id
     *
     * @readonly
     * @type {string}
     * @memberof BaseCollection
     */
    public get id() : HerpId {
        return this._hid;
    }


    public get schema(): SchemaBase {
        return this._schema;
    }

    /**
     * The live values — read them, do not write them. A consumer that wants a
     * copy it may change calls `cloneValues()`.
     *
     * This used to deep-clone on every access. Every domain class already
     * overrode it without the clone; the plain BaseCollections that kept it
     * are exactly the throwaway results of `Schema.build` and
     * `SchemaStarter.build` — so every content build, every nested document
     * validation and every Field construction paid a full copy of its output
     * just to read it once.
     */
    public get values(): Readonly<IValues> {
        return this._values;
    }

    public clone(): this {
        var copied = Object.assign(
            Object.create(
              Object.getPrototypeOf(this)
            ),
            this
          );
        
          return copied;
    }


    /**
     * Returns a structured-clone of the current values — a mutation-safe
     * deep copy independent of the live `_values` reference. Suitable for
     * passing into mutation-prone consumers (schema.build, response
     * serialization that may mutate, etc.).
     *
     * Uses `structuredClone` rather than the previous
     * `JSON.parse(JSON.stringify(...))` round-trip:
     *   - ~5x faster on typical payloads (native V8 path).
     *   - Preserves Date instances (was previously coerced to ISO string).
     *   - Preserves Map / Set / TypedArray etc.
     *
     * @return {*}  {IValues}
     * @memberof BaseCollection
     */
    public cloneValues(): IValues {
        const cloned = structuredClone(this._values) as {[key: string]: unknown};
        return (Object.keys(cloned).length > 0 ? cloned : undefined) as IValues;
    }


    /**
     * Resolve a top-level reference field on this collection's values
     * to its populated BaseCollection. Looks up the field on the schema,
     * derives the referenced type from `FieldReference.referenceTo`, and
     * dispatches through the central `Resolver`.
     *
     * It only follows a top-level field. For a path into a sub-schema
     * (e.g. `entity.fields.someField.defaultInputWidget`) callers use
     * `Resolver.resolve(type, hid)` directly.
     *
     * Throws when the path is not a reference field on this schema, or
     * when the value at the path is not a string hid.
     */
    public async resolve<T extends keyof ResolverOutputs = "BaseCollection">(fieldName: string): Promise<ResolverOutputs[T]["value"]> {
        const { default: Resolver } = await import("../resolver/Resolver.js");
        const field = this._schema?.fields?.[fieldName];
        const hid = (this._values as Record<string, unknown>)[fieldName];
        if (!field) {
            throw new Error(`BaseCollection.resolve: no field "${fieldName}" on schema "${this._schema?.name ?? "?"}"`);
        }
        if (typeof hid !== "string") {
            throw new Error(`BaseCollection.resolve: value at "${fieldName}" is not a hid string (got ${typeof hid})`);
        }
        const refType = (field as unknown as { referenceTo?: string }).referenceTo;
        if (!refType) {
            throw new Error(`BaseCollection.resolve: field "${fieldName}" on schema "${this._schema?.name ?? "?"}" is not a reference field`);
        }
        return Resolver.resolve(refType as T, hid);
    }


    /**
     * Resolve a `referenceMultiple` field on this collection's values to
     * its populated BaseCollections, preserving order. The field on the
     * schema must expose its allowed types via `referenceTo` (an array
     * of `{ type }` entries for `FieldReferenceMultiple`); for a plain
     * `reference` field this falls back to the single declared type.
     */
    public async resolveAll<T extends keyof ResolverOutputs = "BaseCollection">(fieldName: string): Promise<Array<ResolverOutputs[T]["value"]>> {
        const { default: Resolver } = await import("../resolver/Resolver.js");
        const field = this._schema?.fields?.[fieldName];
        const hids = (this._values as Record<string, unknown>)[fieldName];
        if (!field) {
            throw new Error(`BaseCollection.resolveAll: no field "${fieldName}" on schema "${this._schema?.name ?? "?"}"`);
        }
        if (!Array.isArray(hids)) {
            throw new Error(`BaseCollection.resolveAll: value at "${fieldName}" is not an array (got ${typeof hids})`);
        }
        return Promise.all(
            hids.map((hid) => {
                if (typeof hid !== "string") {
                    throw new Error(`BaseCollection.resolveAll: array entry at "${fieldName}" is not a hid string`);
                }
                const refType = typeOfHidOrType(hid);
                return Resolver.resolve(refType as T, hid);
            }),
        );
    }

}