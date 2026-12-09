import type { IFieldPreparation, IFieldWithPreparation, IValidationOptions, RecordReader } from '../../schemas/ISchema.js';
import type { IFieldSerial as IFieldSerialBase, Hid } from 'herp-types';
import type { OverrideKeys } from '../../utils/TypescriptHelpers.js';
import type { IField } from '../Field.js';
import Joi from "joi";
import Field from '../Field.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import { StorageTypes } from '../../../adapters/MongoAdapter.js';

import { indexDrawKey, parse, resolveExpressions, resolveExpressionDetailed, type ContextExpression, type Expression } from 'herp-expressions';
import { normalizeContextPath } from 'herp-context';
import { fieldTypeOf } from 'herp-types';
import ContextService from '../../contexts/ContextService.js';
import { drawCounters } from '../../counters/counterDraws.js';
import { counterDrawsOf, indexFormatProblems, printedScopeValue } from '../../counters/counterScope.js';
import type { ICounterDraw } from '../../counters/CounterService.js';
import { followedReference, isFieldDefinition, isReferenceFieldType } from '../storedReferences.js';
import { isWithheld, loadPreparationRecord, type IPreparationRecord, type IWithheldRecord } from '../../schemas/preparationRecords.js';
import { isWalkable } from '../../utils/valuePaths.js';

export interface IFieldSerial extends OverrideKeys<IFieldSerialBase, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}
import HerpId from '../../utils/idProvider/IdProvider.js';

/**
 * @file The serial field: a human-readable identifier generated once, when the record is written,
 * from a format of counters (`{{index(…)}}`), dates and the record's own data. A record context path
 * follows only references, at the hid the record stores, and reads what it reaches as the writer
 * reads it. On a record that is already stored, a serial whose path reaches what that read withholds
 * stays missing: the write goes through, and a later write by someone who reads it generates it.
 * A sensitive serial (a credential like an api key secret) is only made when the record is created.
 * A counter may have a scope of record paths (`{{index(productSku;4;scope:record:/product.code)}}`):
 * the record's values then pick the counter it draws from (counterScope.ts). A format whose scope
 * cannot pick a counter (another context key, a `:` in a counter name, two scopes for one counter)
 * is refused in the configuration.
 */

/** The context key a serial format uses to read the record being created. */
const RECORD_CONTEXT_KEY = 'record';

/** What a record context path answers when the writer's read withholds what it needs. */
const WITHHELD = Symbol('withheld');

/** A record the pass loaded: as the writer reads it, or the note that they may not read it. */
type LoadedRecord = IPreparationRecord | IWithheldRecord | undefined;

/**
 * A step of a record context path: a value and the field it is a value of. On a record (the one
 * being written, or one a reference led to) `fieldOf` names the field of each of its values. Inside
 * a record a reference led to, `loaded` is that record and `inLoaded` the path from its root, so a
 * missing value can be told apart from one the writer's read withholds.
 */
interface IWalkLevel {
    readonly value: unknown;
    readonly field?: IField;
    readonly fieldOf?: (name: string) => IField | undefined;
    readonly loaded?: IPreparationRecord;
    readonly inLoaded?: ReadonlyArray<string>;
}

/** The field of a value inside `field`'s value: a list's or keyValue's `items`, a document's or block's sub-field. */
function childField(field: IField | undefined, segment: string): IField | undefined {
    if (!field) { return undefined; }
    if (isFieldDefinition(field.items)) { return field.items; }
    if (isWalkable(field.fields) && !Array.isArray(field.fields)) {
        const child = field.fields[segment];
        return isFieldDefinition(child) ? child : undefined;
    }
    return undefined;
}

/** The context keys a scope of a serial format may read: only the record, which `prepare` resolves before it draws. */
const SCOPE_RULE = { contextKeys: [RECORD_CONTEXT_KEY] };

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
     * The numbers drawn for the format's counters, by draw key (the counter name, with the scope
     * for a scoped counter) — handed to the resolver as `indices`. Empty when a record path or a
     * scope value stayed unresolved: the create fails then, and a failed create must not draw a
     * number.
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
 * The path walks the record's own values with their fields and follows a
 * reference field into the record it names — at the hid the field stores (its
 * declared type with the given id, see storedReferences), never through a
 * hid-shaped value of any other field — and reads that record as the writer
 * reads it (`readRecord`): a record they may not read resolves to nothing, a
 * field they may not read is absent. At most `MAX_REFERENCE_LOADS` records per
 * path, which covers the record's own values, fields of directly referenced
 * records, and one level beyond (record → reference → reference → field).
 * `build` is synchronous, so those
 * loads run in the asynchronous preparation pass (`IFieldWithPreparation`,
 * awaited by every write path via `Schema.prepare`); `validate` reads the
 * resolved values back and fails the CREATE when a context path stayed
 * unresolved — a serial number must be complete.
 *
 * A write to a record that is already stored (`existingRecord`: an update, a
 * delete, a kanban move, a bulk edit) generates a serial the record still
 * misses only from what the writer reads. When their read withholds what a
 * path needs — a record they may not read, a value their roles hide — the
 * serial stays missing: no number is drawn, no fallback stands in, and the
 * write is not refused for it. Someone who reads it generates the full serial
 * with a later write. A create keeps its rule (fallback, or refusal).
 * A sensitive serial is a credential and is never generated by such a write,
 * only by the create.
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

    /** Refuses a format whose counter scope cannot pick a counter (see SCOPE_RULE and counterScope.ts). */
    private static readonly _formatCheck: Joi.CustomValidator<string> = (value, helpers) => {
        const problems = indexFormatProblems(value, SCOPE_RULE);
        // The text goes in as a local, so the braces of a format never read as a Joi template.
        return problems.length > 0 ? helpers.message({ custom: "{#problems}" }, { problems: problems.join(" ") }) : value;
    };

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__serial").toString()),
            fieldType: Joi.string().valid('serial').required(),
            defaultValue: Joi.string().optional(),
            format: Joi.string().required().custom(FieldSerial._formatCheck, "counter scope").label("Format").meta({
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
    public async prepare({ values, valuesBefore, path, allocateCounters, fieldOf, readRecord, existingRecord }: IFieldPreparation): Promise<IPreparedSerialContext | undefined> {
        if (this._format === undefined || this.optional === true) { return undefined; }
        // Only a write that stores the record generates its serial.
        if (allocateCounters !== true) { return undefined; }
        // A sensitive serial is a credential, for example the secret of an api key. It is made once,
        // when the record is created. A later write never makes a new one, also when the record
        // misses it: the real value can live outside the record (the secret store), and a new one
        // would silently replace it at the next boot.
        if (existingRecord === true && this.sensitive === true) { return undefined; }

        // Generation only happens when no value exists on either side — the
        // same gate `validate` applies (and updates never regenerate). The
        // entry key comes from the preparation's OWN path: inside a multiple/
        // keyValue container one field instance serves every entry, so the
        // instance-stamped `_path` may still point at another entry (or another
        // record entirely) from an earlier validate run.
        const fieldPath = path ?? this._path;
        const ownKey = fieldPath[fieldPath.length - 1] ?? this.name;
        if (values?.[ownKey] !== undefined || valuesBefore?.[ownKey] !== undefined) { return undefined; }

        const expressions = this._expressions();
        const contextExpressions = expressions
            .filter((expression): expression is ContextExpression => expression.type === 'context');

        // Other context keys are not the record's business — they resolve at
        // validate time through an explicitly passed resolverContext (e.g. a
        // workflow-bound context) or fail the create. The scope paths of a
        // counter are record paths too: they pick the counter before it draws.
        const recordPaths = new Map<string, string>(); // resolved-values key → expression path
        const scopePaths = expressions.flatMap((expression) => expression.type === 'index' ? expression.scope ?? [] : []);
        for (const expression of [...contextExpressions, ...scopePaths]) {
            if (expression.contextKey !== RECORD_CONTEXT_KEY) { continue; }
            const key = `${expression.contextKey}:${expression.path}`;
            if (!recordPaths.has(key)) { recordPaths.set(key, expression.path); }
        }

        // Paths are independent of each other — resolve them concurrently. The
        // per-pass cache holds the load PROMISES, so paths sharing a referenced
        // record share one load even while it is still in flight.
        const loaded = new Map<string, Promise<LoadedRecord>>();
        const resolved: Record<string, unknown> = {};
        let withheld = false;
        // The record being written, with the fields of its level; a direct call without them
        // (outside Schema.prepare) reads its own values and follows no reference.
        const record: IWalkLevel = { value: values, fieldOf: fieldOf ?? (() => undefined) };
        await Promise.all([...recordPaths].map(async ([key, expressionPath]) => {
            const value = await this._resolveRecordPath(record, expressionPath, loaded, readRecord);
            if (value === WITHHELD) { withheld = true; } else if (value !== undefined) { resolved[key] = value; }
        }));

        // A record that is already stored keeps its serial missing when the writer's read withholds
        // what it needs: no number is drawn, `validate` leaves it empty (no prepared result, as for a
        // read), so the write is neither refused nor given a stand-in that would stay for good. A
        // create goes on below: what the writer may not read counts as missing there (the format's
        // fallback, or a refused create).
        if (withheld && existingRecord === true) { return undefined; }

        // A record expression that resolves to nothing fails the create in validate — draw nothing
        // for it. Judged by the same grammar validate uses, so an authored fallback or a `count`
        // over an absent list counts as complete. Other context keys resolve at validate time.
        const readResolved = (contextKey: string, contextPath: string): unknown => resolved[`${contextKey}:${contextPath}`];
        const complete = contextExpressions.every((expression) => {
            if (expression.contextKey !== RECORD_CONTEXT_KEY) { return true; }
            try {
                const value = resolveExpressionDetailed(expression, { resolvePath: readResolved }).value;
                return value !== undefined && value !== null;
            } catch {
                return false; // an authored `error:` fallback
            }
        });
        // A scope value that stays missing picks no counter: no draw, and validate fails the create.
        const draws = complete ? counterDrawsOf(expressions, printedScopeValue(expressions, readResolved)) : undefined;
        const counters = draws ? await drawCounters(draws) : undefined;
        return { values: resolved, indices: counters?.indices ?? {}, counterDraws: counters?.counterDraws ?? [] };
    }

    /**
     * Walks a context path over the record's values (same slash/dot notation
     * as herp-context's `resolveContextValue`), each value with the field it is
     * a value of. Where the path goes on past a reference field, it continues
     * inside the record the reference names, loaded at the hid the field stores
     * (see storedReferences.followedReference) as the writer reads it — capped
     * at `MAX_REFERENCE_LOADS` per path. A value of any other field is data: the
     * path never leaves the record through it, whatever it looks like. A path
     * that ends at a reference reads the hid the record stores. `WITHHELD` when
     * the path steps onto a record the writer may not read, or onto a value of a
     * loaded record their read lacks while the record stores one. A path that
     * steps onto a credential (a sensitive field or a secret) resolves to
     * nothing, so a create fails as for a missing value.
     */
    private async _resolveRecordPath(
        record: IWalkLevel,
        path: string,
        loaded: Map<string, Promise<LoadedRecord>>,
        readRecord: RecordReader | undefined,
    ): Promise<unknown> {
        // The ONE context-path normalization (herp-context) — record paths use
        // the same slash/dot grammar as every other context expression.
        const normalized = normalizeContextPath(path);
        if (!normalized) { return undefined; } // the whole record is no serial segment

        let level: IWalkLevel = record;
        let loads = 0;

        for (const segment of normalized.split('.')) {
            if (level.field && isReferenceFieldType(level.field.fieldType)) {
                // A reference: the path goes on inside the record it names, as the record stores it.
                const hid = followedReference(level.field, level.value);
                if (!hid || loads >= FieldSerial.MAX_REFERENCE_LOADS) { return undefined; }
                loads += 1;
                const target = await this._loadRecord(hid, loaded, readRecord);
                if (isWithheld(target)) { return WITHHELD; }
                if (!target) { return undefined; }
                level = { value: target.values, fieldOf: (name) => target.fieldOf(name), loaded: target, inLoaded: [] };
            }

            const current = level.value;
            const inLoaded = level.loaded ? [...(level.inLoaded ?? []), segment] : undefined;
            if (current === null || typeof current !== 'object' || !Object.prototype.hasOwnProperty.call(current, segment)) {
                // Missing, or withheld by the writer's read: only a loaded record can tell.
                return level.loaded && inLoaded && level.loaded.withholds(inLoaded) ? WITHHELD : undefined;
            }
            level = {
                value: (current as Record<string, unknown>)[segment],
                field: level.fieldOf ? level.fieldOf(segment) : childField(level.field, segment),
                loaded: level.loaded,
                inLoaded,
            };
            // A credential never goes into a serial: the payload of a secret holds its plain value.
            // A secret inside a document comes as its raw definition without the sensitive flag,
            // so its field type is checked too.
            if (level.field?.sensitive === true || level.field?.fieldType === 'secret') { return undefined; }
        }
        if (level.value === undefined && level.loaded && level.inLoaded && level.loaded.withholds(level.inLoaded)) {
            return WITHHELD; // a read that keeps the key but not its value
        }
        return level.field && isReferenceFieldType(level.field.fieldType)
            ? followedReference(level.field, level.value)
            : level.value;
    }

    /**
     * Loads a referenced record as the writer reads it (see
     * preparationRecords), cached per pass. The cache holds the load promise,
     * so concurrent paths share one load. A record that does not exist resolves
     * to `undefined` (the create then fails in validate, naming the path, or
     * takes the format's fallback), one the writer may not read to a withheld
     * record (so does a create; a write to a stored record leaves the serial
     * missing); any other failure is an infrastructure fault — it surfaces to
     * the caller and is never cached.
     */
    private _loadRecord(hid: string, loaded: Map<string, Promise<LoadedRecord>>, readRecord: RecordReader | undefined): Promise<LoadedRecord> {
        const inFlight = loaded.get(hid);
        if (inFlight) { return inFlight; }

        const load = loadPreparationRecord(hid, readRecord).catch((error: unknown) => {
            loaded.delete(hid); // transient fault: never memoise the failure
            throw error;
        });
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
            if (resolvedPaths.has(key)) { return resolvedPaths.get(key); }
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
                if (expression.type !== 'context') { continue; }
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
            this._assertScopesDrawn(expressions, prepared, resolvePath);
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

    /**
     * Fails a create whose scoped counter drew no number because a scope value is missing, naming
     * the path — the serial would otherwise print 0 for its index.
     */
    private _assertScopesDrawn(expressions: Expression[], prepared: IPreparedSerialContext, resolvePath: (contextKey: string, path: string) => unknown): void {
        const scopeValue = printedScopeValue(expressions, resolvePath);
        for (const expression of expressions) {
            if (expression.type !== 'index' || !expression.indexName || !expression.scope?.length || indexDrawKey(expression) in prepared.indices) { continue; }
            const missing = expression.scope.find((entry) => {
                const value = scopeValue(entry.contextKey, entry.path);
                return typeof value !== 'string' && !(typeof value === 'number' && Number.isFinite(value));
            });
            const where = missing ? `"${missing.contextKey}:${missing.path}"` : `of "${expression.indexName}"`;
            throw new ValidationError({
                path: this._path,
                message: `The serial format could not resolve the counter scope ${where} — the reference is empty or the field has no value.`,
            });
        }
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
