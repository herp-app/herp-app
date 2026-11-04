import type { IFieldPreparation, IFieldWithPreparation, IValidationOptions } from '../../schemas/ISchema.js';
import type { IFieldSerial as IFieldSerialBase, Hid } from 'herp-types';
import type { OverrideKeys } from '../../utils/TypescriptHelpers.js';
import type { IValues } from '../BaseCollection.js';
import Joi from "joi";
import Field from '../Field.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import NotFoundError from '../../systemLogMessages/NotFoundError.js';
import { StorageTypes } from '../../../adapters/MongoAdapter.js';

import { parse, resolveExpressions, resolveExpressionDetailed, type ContextExpression, type Expression } from 'herp-expressions';
import { normalizeContextPath } from 'herp-context';
import { fieldTypeOf, isHid } from 'herp-types';
import ContextService from '../../contexts/ContextService.js';
import { getHid } from '../../utils/helper.js';
import { counterNamesOf, drawCounters } from '../../counters/counterDraws.js';
import type { ICounterDraw } from '../../counters/CounterService.js';

export interface IFieldSerial extends OverrideKeys<IFieldSerialBase, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}
import HerpId from '../../utils/idProvider/IdProvider.js';

/**
 * @file The serial field: a human-readable identifier generated once, when the record is written,
 * from a format of counters (`{{index(…)}}`), dates and the record's own data.
 */

/** The context key a serial format uses to read the record being created. */
const RECORD_CONTEXT_KEY = 'record';

/** What the preparation pass hands to `validate` — see `prepare`. */
export interface IPreparedSerialContext {
    /**
     * Resolved `{{context(record:…)}}` values, keyed by `contextKey:path`
     * exactly as authored in the format. A key that could not be resolved
     * (empty reference, missing field) is simply absent — `validate` turns
     * that into a create-time error, because a serial must be complete.
     */
    values: Record<string, unknown>;
    /**
     * The numbers drawn for the format's counters, by counter name — handed to the resolver as
     * `indices`. Empty when a record path stayed unresolved: the create fails then, and a failed
     * create must not draw a number.
     */
    indices: Record<string, number>;
    /** The draws behind `indices`, so a failed write can give them back (counterDraws.ts). */
    counterDraws: Array<ICounterDraw>;
}

/**
 * A field handling serial number. This is mainly for human identification and is customizable
 *
 * Formats may read the record being created via `{{context(record:/path)}}`
 * (e.g. `{{context(record:/product.productType.code)}}-{{index(productSku;5)}}`).
 * The path walks the record's own values and follows reference fields by
 * loading the referenced record with system context — at most
 * `MAX_REFERENCE_LOADS` records per path, which covers the record's own
 * values, fields of directly referenced records, and one level beyond
 * (record → reference → reference → field). `build` is synchronous, so those
 * loads run in the asynchronous preparation pass (`IFieldWithPreparation`,
 * awaited by every write path via `Schema.prepare`); `validate` reads the
 * resolved values back and fails the CREATE when a context path stayed
 * unresolved — a serial number must be complete.
 *
 * A serial is generated only for a write: the pass runs with `allocateCounters`
 * and draws the numbers of the format's counters there (CounterService, one
 * atomic draw per counter). Without that pass — reads, dry-runs, plain `build`
 * calls — `validate` leaves a missing serial empty instead of handing out a
 * number that would never be stored.
 *
 * @export
 * @class FieldSerial
 * @extends {Field}
 */
export default class FieldSerial extends Field implements IFieldWithPreparation {
    public readonly storageType = StorageTypes.String;

    static fieldType: IFieldSerial["fieldType"] = 'serial';
    static fieldInformation = { 
        label: "Serial", 
        description: "An auto-generated serial number field",
        expressions: {
            mode: "store",
            allowed: ['index', 'date', 'generate', 'parentIndex', 'text', 'context'],
        },
    };

    private _format: string;
    /** Lazily parsed `_format` — the format is immutable, so parse runs once per instance. */
    private _parsedFormat?: Expression[];

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__serial").toString()),
            fieldType: Joi.string().valid('serial').required(),
            defaultValue: Joi.string().optional(),
            format: Joi.string().required().label("Format").meta({
                expressions: { mode: 'store', allowed: ['index', 'date', 'generate', 'parentIndex', 'text', 'context'] },
            }),
        })
        .id('FieldSerial');

    static schema = new SchemaStarter(fieldTypeOf(FieldSerial.fieldType), FieldSerial.schemaRaw);

    /**
     * Creates an instance of FieldSerial.
     * @param {IFieldSerial)} field configuration of the fields behavior
     * @memberof FieldSerial
     */
    constructor(field: IFieldSerial) {
        super({
            ...field,
            expressions: {
                mode: 'resolve',
                allowed: ['index', 'date', 'generate', 'parentIndex', 'text', 'context'],
            },
        }, FieldSerial.schema);
        this._format = field.format;
    }

    /** How many records one context path may load while following references. */
    private static readonly MAX_REFERENCE_LOADS = 3;

    /** The parsed format — parsed once, the format never changes. */
    private _expressions(): Expression[] {
        return this._parsedFormat ??= parse(this._format);
    }

    /**
     * Resolves the format's `{{context(record:…)}}` expressions against the
     * incoming record BEFORE the synchronous `validate` runs (see
     * `IFieldWithPreparation`) — following references means loading records,
     * which `validate` cannot await. Returns `undefined` whenever generation
     * cannot happen anyway (value supplied, optional field, no context
     * expressions), so legacy formats pay nothing.
     */
    public async prepare({ values, valuesBefore, path, allocateCounters }: IFieldPreparation): Promise<IPreparedSerialContext | undefined> {
        if (this._format === undefined || this.optional === true) return undefined;
        // Only a write that stores the record generates its serial.
        if (allocateCounters !== true) return undefined;

        // Generation only happens when no value exists on either side — the
        // same gate `validate` applies (and updates never regenerate). The
        // entry key comes from the preparation's OWN path: inside a multiple/
        // keyValue container one field instance serves every entry, so the
        // instance-stamped `_path` may still point at another entry (or another
        // record entirely) from an earlier validate run.
        const fieldPath = path ?? this._path;
        const ownKey = fieldPath[fieldPath.length - 1] ?? this.name;
        if (values?.[ownKey] !== undefined || valuesBefore?.[ownKey] !== undefined) return undefined;

        const contextExpressions = this._expressions()
            .filter((expression): expression is ContextExpression => expression.type === 'context');

        // Other context keys are not the record's business — they resolve at
        // validate time through an explicitly passed resolverContext (e.g. a
        // workflow-bound context) or fail the create.
        const recordPaths = new Map<string, string>(); // resolved-values key → expression path
        for (const expression of contextExpressions) {
            if (expression.contextKey !== RECORD_CONTEXT_KEY) continue;
            const key = `${expression.contextKey}:${expression.path}`;
            if (!recordPaths.has(key)) recordPaths.set(key, expression.path);
        }

        // Paths are independent of each other — resolve them concurrently. The
        // per-pass cache holds the load PROMISES, so paths sharing a referenced
        // record share one load even while it is still in flight.
        const loaded = new Map<string, Promise<IValues | undefined>>();
        const resolved: Record<string, unknown> = {};
        await Promise.all([...recordPaths].map(async ([key, expressionPath]) => {
            const value = await this._resolveRecordPath(values, expressionPath, loaded);
            if (value !== undefined) resolved[key] = value;
        }));

        // A record expression that resolves to nothing fails the create in validate — draw nothing
        // for it. Judged by the same grammar validate uses, so an authored fallback or a `count`
        // over an absent list counts as complete. Other context keys resolve at validate time.
        const complete = contextExpressions.every((expression) => {
            if (expression.contextKey !== RECORD_CONTEXT_KEY) return true;
            try {
                const value = resolveExpressionDetailed(expression, {
                    resolvePath: (contextKey, contextPath) => resolved[`${contextKey}:${contextPath}`],
                }).value;
                return value !== undefined && value !== null;
            } catch {
                return false; // an authored `error:` fallback
            }
        });
        const counters = complete ? await drawCounters(counterNamesOf(this._expressions())) : undefined;
        return { values: resolved, indices: counters?.indices ?? {}, counterDraws: counters?.counterDraws ?? [] };
    }

    /**
     * Walks a context path over the record's values (same slash/dot notation
     * as herp-context's `resolveContextValue`). A segment that is not present
     * on the current level but sits behind a reference value (hid string or
     * populated record) continues INSIDE the referenced record, loaded with
     * system context — capped at `MAX_REFERENCE_LOADS` per path.
     */
    private async _resolveRecordPath(
        values: IValues | undefined,
        path: string,
        loaded: Map<string, Promise<IValues | undefined>>,
    ): Promise<unknown> {
        // The ONE context-path normalization (herp-context) — record paths use
        // the same slash/dot grammar as every other context expression.
        const normalized = normalizeContextPath(path);
        if (!normalized) return undefined; // the whole record is no serial segment

        let current: unknown = values;
        let loads = 0;

        for (const segment of normalized.split('.')) {
            if (current === null || current === undefined) return undefined;

            // The level already carries the segment (own values, populated
            // references, loaded records alike) — step straight in.
            if (typeof current === 'object' && Object.prototype.hasOwnProperty.call(current, segment)) {
                current = (current as Record<string, unknown>)[segment];
                continue;
            }

            // Otherwise the level must be a reference — continue inside the
            // record behind it. getHid covers plain hids and populated records;
            // anything else that still stringifies to a hid (e.g. a HerpId
            // instance) is taken as-is. `isHid` checks the real hid shape, so a
            // dotted plain value ("1.2.3") is unresolvable, not a reference.
            const hid = getHid(current) || String(current);
            if (!isHid(hid) || loads >= FieldSerial.MAX_REFERENCE_LOADS) return undefined;
            loads += 1;
            current = (await this._loadRecordValues(hid, loaded))?.[segment];
        }
        return current;
    }

    /**
     * Loads a referenced record's values with system context, cached per pass.
     * The cache holds the load promise, so concurrent paths share one load. A
     * record that does not exist resolves to `undefined` (the create then fails
     * in validate, naming the path); any other failure is an infrastructure
     * fault — it surfaces to the caller and is never cached.
     */
    private _loadRecordValues(hid: string, loaded: Map<string, Promise<IValues | undefined>>): Promise<IValues | undefined> {
        const inFlight = loaded.get(hid);
        if (inFlight) return inFlight;

        const load = (async (): Promise<IValues | undefined> => {
            // Imported lazily: ContentService pulls in the schema/field stack, so
            // a static import would close a cycle back onto this module.
            const { default: ContentService } = await import('../../content/ContentService.js');
            try {
                return (await ContentService.getInstance().getByHerpId(new HerpId(hid)))?.values;
            } catch (error) {
                if (error instanceof NotFoundError) return undefined; // dangling reference — genuinely unresolvable
                loaded.delete(hid); // transient fault: never memoise the failure
                throw error;
            }
        })();
        loaded.set(hid, load);
        return load;
    }

    /** The preparation result of this field at its current path, if a write prepared it. */
    private _prepared(validationOptions: IValidationOptions): IPreparedSerialContext | undefined {
        return validationOptions.prepared?.get(this._path.join("/")) as IPreparedSerialContext | undefined;
    }

    private _generateSerialNumber(validationOptions: IValidationOptions, prepared: IPreparedSerialContext) {
        const expressions = this._expressions();

        const external = validationOptions.resolverContext; // e.g. a workflow-bound context

        // Record values resolved by the preparation pass come first; every
        // other context key falls through to an explicitly passed resolver.
        // Memoised, so the create-time completeness check and the final format
        // resolution below resolve every context path exactly once.
        const resolvedPaths = new Map<string, unknown>();
        const resolvePath = (contextKey: string, path: string): unknown => {
            const key = `${contextKey}:${path}`;
            if (resolvedPaths.has(key)) return resolvedPaths.get(key);
            const value = key in prepared.values
                ? prepared.values[key]
                : external?.resolvePath?.(contextKey, path);
            resolvedPaths.set(key, value);
            return value;
        };

        // A serial must be complete: on CREATE every context expression has to
        // resolve to a value — through the ONE expression grammar the package
        // implements, so transforms and authored fallbacks count exactly as
        // they will in the final resolution (a `count` over an absent list is
        // an honest 0, an authored `error:` fallback carries its own message).
        // Checked BEFORE the full format resolves, so a failed create burns no
        // index number: the preparation pass drew the counters only when every
        // record path resolved, and a failed write gives drawn numbers back.
        // Other modes stay tolerant, like every read path.
        if (validationOptions.validationMode === ValidationMode.create) {
            for (const expression of expressions) {
                if (expression.type !== 'context') continue;
                let resolvedValue: unknown;
                try {
                    resolvedValue = resolveExpressionDetailed(expression, { resolvePath }).value;
                } catch (error) {
                    // the expression's authored `error:` fallback
                    throw new ValidationError({
                        path: this._path,
                        message: (error as Error).message,
                    });
                }
                if (resolvedValue === undefined || resolvedValue === null) {
                    throw new ValidationError({
                        path: this._path,
                        message: `The serial format could not resolve "${expression.contextKey}:${expression.path}" — the reference is empty or the field has no value.`,
                    });
                }
            }
        }

        const resolverContext = {
            ...ContextService.getInstance().getSystemResolverContext(),
            indices: {
                ...prepared.indices,
                _parent: Number(this._path[this._path.length - 2]) >= 0
                    ? Number(this._path[this._path.length - 2]) + 1
                    : 1,
            },
            resolvePath,
        };

        return String(resolveExpressions(expressions, resolverContext));
    }

    /** A serial with a format generates its number; it is no default. */
    public get generatesValue(): boolean {
        return this._format !== undefined && this.optional !== true;
    }

    /**
     * Validates and returns the value. If not valid it throws an error. It also sets defaultValue if value is undefined and reset value if field is protected
     *
     * @param {IValidationOptions} validationOptions create or update validation
     * @param {unknown} [value] the data to validate
     * @param {unknown} [valueBeforeUpdate] holds the old data before overwritten by value in case of an update
     * @return {*}  {unknown}
     * @memberof FieldSerial
     */
    public validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?: unknown): unknown {
        const { validationMode } = validationOptions;

        // its a non changing update - no value should be updated
        if (validationMode === ValidationMode.update && valueBeforeUpdate !== undefined) {
            return valueBeforeUpdate;
        }

        // this field is forbidden but on update return the value before
        if (
            this._forbidden
            && validationMode === ValidationMode.update
            && valueBeforeUpdate !== undefined ) {
            return valueBeforeUpdate;
        }

        // this field is forbidden
        if (this._forbidden) {
            return undefined;
        }

        // no value is given
        if (
            validationMode !== ValidationMode.update &&
            this._format !== undefined &&
            value === undefined &&
            valueBeforeUpdate === undefined
        ) {
            if (this.optional === true) {
                return this.defaultValue;
            }
            // Generated only when a write's preparation pass drew the numbers; anything else
            // (a read of a record stored without it, a dry-run) leaves the serial empty.
            const prepared = this._prepared(validationOptions);
            return prepared ? this._generateSerialNumber(validationOptions, prepared) : undefined;
        }

        // this field should be reset
        if (validationMode === ValidationMode.update && value === null) {
            return undefined;
        }

        // empty value when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return null;
        }

        // validate data
        let joi = Joi.string().allow(null);

        // this field is required
        if (
            [
                ValidationMode.update,
                ValidationMode.saveLoad,
                ValidationMode.saveRead,
            ].indexOf(validationMode) === -1
            && this.optional !== true
        ) {
            joi = joi.required();
        }

        // validation
        let output = joi.validate(value);
        if (output.error) {
            throw new ValidationError({
                path: this._path,
                message: output.error.details[0].message,
            });
        }
        output = output.value;

        return output;
    }

    public getDefinition(): IFieldSerial {
        return {
            ...super.getDefinition(),
            fieldType: FieldSerial.fieldType,
            format: this._format,
        } as IFieldSerial;
    }
}
