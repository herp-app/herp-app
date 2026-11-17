import type { ISchema } from "../schemas/ISchema.js";
import type { IField } from "../fields/Field.js";
import type User from "../user/User.js";
import { consoleLog } from "../utils/helper.js";
import ContentService from "../content/ContentService.js";
import EventLogService from "../eventLogs/EventLogService.js";
import { getFiltersForField } from "./FilterUtils.js";
import { parseContentType } from "herp-types";

/**
 * @file Filter entries for the runtime schemas behind dynamic-document values fields: scoped to one
 * source record, or aggregated over the type (cached, invalidated by content events).
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
/** Same condition-block widget FilterFormSchema assigns its entries. */
const CONDITION_WIDGET = "FieldWidget.624bed69bc690b5417e69724";
/** Upper bound on schema-carrying records an aggregate reads. */
const AGGREGATE_LIMIT = 200;

interface IDynamicValuesField {
    /** Entity key of the values field (the filter path prefix). */
    key: string;
    label: string;
    /** Sibling reference key + the schema field on ITS target. */
    referenceField: string;
    schemaField: string;
    /** The reference target — "Content__bundle__entity". */
    sourceType: string;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

/** What makes two same-key attribute definitions COMPARABLE for one shared
 *  filter entry — the properties the value input and conversion key off. */
function attributeIdentity(definition: Record<string, unknown>): string {
    const reference = asRecord(definition.reference);
    const items = asRecord(definition.items);
    return JSON.stringify({
        fieldType: definition.fieldType,
        vocabulary: definition.vocabulary,
        reference: reference?.type,
        items: items?.fieldType,
    });
}

/**
 * Filter entries for the RUNTIME schemas behind `dynamicDocumentValues`
 * fields — what the static FilterFormSchema cannot know.
 *
 * Two flavours, one entry shape (FilterFormSchema's slash-path blocks, so the
 * web condition builder renders them unchanged):
 *
 *  - SCOPED (`getScopedEntries`): the effective attribute schema of ONE source
 *    record — a view pinned to one product offers its attributes,
 *    product-specific extras included. Resolved user-scoped through
 *    `ContentResolver.getEffectiveSchema`, not cached (one record read per
 *    filter-schema request).
 *
 *  - AGGREGATE (`getAggregateEntries`): the union over the TYPE level. When
 *    the source's schema field inherits, the parent records (few, stable,
 *    add-only ⇒ comparable per type) are aggregated; without inheritance the
 *    source records themselves, capped at {@link AGGREGATE_LIMIT} (logged).
 *    Read system-level ON PURPOSE: the result is label/offer data cached
 *    globally, record access itself stays permission-gated. Cached per
 *    entity, invalidated through the content events of the aggregated
 *    entities.
 *
 * Same-key attributes with the SAME identity collapse into one entry; a
 * conflicting identity falls back to a generically typed entry (full operator
 * set, plain value input) — the QUERY path is identical either way, only the
 * value editor loses its specialisation.
 */
class DynamicFilterSchemaService {
    private static instance: DynamicFilterSchemaService;

    public static getInstance(): DynamicFilterSchemaService {
        if (!DynamicFilterSchemaService.instance) {
            DynamicFilterSchemaService.instance = new DynamicFilterSchemaService();
        }
        return DynamicFilterSchemaService.instance;
    }

    private constructor() {}

    /** Aggregate entries per "bundle/entity". */
    private readonly _aggregateCache = new Map<string, ISchema>();
    /** Which cache keys an aggregated entity feeds — for event invalidation. */
    private readonly _dependents = new Map<string, Set<string>>();
    /** Entities already wired to the event bus. */
    private readonly _subscribed = new Set<string>();

    /** The values fields of an entity, read from its content schema. */
    public getDynamicValuesFields(bundle: string, entity: string): Array<IDynamicValuesField> {
        const definition = ContentService.getInstance().getContentSchemaByName(bundle, entity).getDefinition() as unknown as Record<string, Record<string, unknown>>;
        const output: Array<IDynamicValuesField> = [];
        for (const [key, field] of Object.entries(definition)) {
            if (!field || field.fieldType !== "dynamicDocumentValues") { continue; }
            const source = asRecord(field.schemaSource);
            if (!source || typeof source.referenceField !== "string" || typeof source.schemaField !== "string") { continue; }
            const reference = asRecord(definition[source.referenceField]?.reference);
            if (!reference || typeof reference.type !== "string") { continue; }
            output.push({
                key,
                label: String(field.label ?? key),
                referenceField: source.referenceField,
                schemaField: source.schemaField,
                sourceType: reference.type,
            });
        }
        return output;
    }

    /** Effective attributes of ONE source record, user-scoped. */
    public async getScopedEntries(user: User, bundle: string, entity: string, sourceHid: string): Promise<ISchema> {
        // Lazy import: the resolver layer imports FilterService, a static
        // import here would close the cycle.
        const { default: ContentResolver } = await import("../../resolvers/ContentResolver.js");

        const entries: ISchema = {};
        for (const valuesField of this.getDynamicValuesFields(bundle, entity)) {
            if (!sourceHid.startsWith(`${valuesField.sourceType}.`)) { continue; }
            try {
                const resolved = await ContentResolver.getInstance().getEffectiveSchema({
                    user, hid: sourceHid, fieldName: valuesField.schemaField,
                });
                this._addEntries(entries, valuesField, resolved.schema as unknown as Record<string, unknown>);
            } catch {
                // Unreadable source — the static filter schema stands alone.
            }
        }
        return entries;
    }

    /** Type-level attribute union for an entity's values fields, cached. */
    public async getAggregateEntries(bundle: string, entity: string): Promise<ISchema> {
        const cacheKey = `${bundle}/${entity}`;
        const cached = this._aggregateCache.get(cacheKey);
        if (cached) { return cached; }

        const entries: ISchema = {};
        const conflicted = new Set<string>();
        const identities = new Map<string, string>();

        for (const valuesField of this.getDynamicValuesFields(bundle, entity)) {
            const source = parseContentType(valuesField.sourceType);
            if (!source?.bundle || !source.entity) { continue; }
            const { bundle: sourceBundle, entity: sourceEntity } = source;

            // The schema field may inherit — then the PARENT level carries the
            // comparable attributes and is what gets aggregated.
            let aggregateBundle = sourceBundle;
            let aggregateEntity = sourceEntity;
            let aggregateField = valuesField.schemaField;
            try {
                const sourceDefinition = ContentService.getInstance().getContentSchemaByName(sourceBundle, sourceEntity).getDefinition() as unknown as Record<string, Record<string, unknown>>;
                const schemaField = sourceDefinition[valuesField.schemaField];
                const inheritFrom = asRecord(schemaField?.inheritFrom);
                const parentReference = inheritFrom && typeof inheritFrom.referenceField === "string"
                    ? asRecord(sourceDefinition[inheritFrom.referenceField]?.reference)
                    : undefined;
                if (inheritFrom && parentReference && typeof parentReference.type === "string" && typeof inheritFrom.schemaField === "string") {
                    const parent = parseContentType(String(parentReference.type));
                    if (parent?.bundle && parent.entity) {
                        aggregateBundle = parent.bundle;
                        aggregateEntity = parent.entity;
                        aggregateField = inheritFrom.schemaField;
                    }
                }
            } catch {
                continue; // source entity unknown — nothing to offer
            }

            try {
                const records = await ContentService.getInstance().get(aggregateBundle, aggregateEntity, { limit: AGGREGATE_LIMIT });
                if (records.length > AGGREGATE_LIMIT) {
                    consoleLog(`DynamicFilterSchemaService: aggregate for ${cacheKey} reads ${AGGREGATE_LIMIT} of ${records.length} ${aggregateBundle}/${aggregateEntity} records — later ones are not offered as filters.`);
                }
                for (const record of records.data) {
                    const schema = asRecord(record.values?.[aggregateField]);
                    if (!schema) { continue; }
                    this._addEntries(entries, valuesField, schema, { identities, conflicted });
                }
            } catch {
                continue; // unreadable aggregate source — offer nothing for it
            }

            this._dependOn(`${aggregateBundle}/${aggregateEntity}`, cacheKey);
        }

        this._aggregateCache.set(cacheKey, entries);
        return entries;
    }

    /** Injects entries into a FilterFormSchema DEFINITION (its
     *  `filters.items.fields` map) — before widget population. */
    public mergeIntoFilterFormDefinition(definition: ISchema, entries: ISchema): void {
        const filters = (definition as Record<string, { items?: { fields?: ISchema } }>)["filters"];
        if (!filters?.items?.fields) { return; }
        Object.assign(filters.items.fields, entries);
    }

    private _addEntries(
        target: ISchema,
        valuesField: IDynamicValuesField,
        schema: Record<string, unknown>,
        aggregate?: { identities: Map<string, string>; conflicted: Set<string> },
    ): void {
        for (const [attributeKey, rawDefinition] of Object.entries(schema)) {
            const definition = asRecord(rawDefinition);
            if (!definition || typeof definition.fieldType !== "string") { continue; }

            // A repeatable group offers its MEMBERS (mongo matches inside the
            // array transparently); everything else is offered as itself.
            if (definition.fieldType === "multiple") {
                const items = asRecord(definition.items);
                const memberFields = items?.fieldType === "document" ? asRecord(items.fields) : undefined;
                if (memberFields) {
                    for (const [memberKey, rawMember] of Object.entries(memberFields)) {
                        const member = asRecord(rawMember);
                        if (!member || typeof member.fieldType !== "string") { continue; }
                        this._addEntry(target, valuesField, `${attributeKey}.${memberKey}`, member, aggregate);
                    }
                    continue;
                }
            }

            this._addEntry(target, valuesField, attributeKey, definition, aggregate);
        }
    }

    private _addEntry(
        target: ISchema,
        valuesField: IDynamicValuesField,
        attributePath: string,
        definition: Record<string, unknown>,
        aggregate?: { identities: Map<string, string>; conflicted: Set<string> },
    ): void {
        const path = `${valuesField.key}/${attributePath.replace(/\./g, "/")}`;

        if (aggregate) {
            const identity = attributeIdentity(definition);
            const known = aggregate.identities.get(path);
            if (known === identity && !aggregate.conflicted.has(path)) { return; } // same shape, already offered
            if (known !== undefined && known !== identity && !aggregate.conflicted.has(path)) {
                // Same key, different shape across types: fall back to the
                // generic entry — the query path stays valid, only the value
                // editor loses its specialisation.
                aggregate.conflicted.add(path);
                target[path] = this._buildEntry(valuesField, attributePath, {
                    type: "field", bundle: BUNDLE, fieldType: "unknown",
                    name: attributePath, label: String(definition.label ?? attributePath), optional: true,
                });
                return;
            }
            if (aggregate.conflicted.has(path)) { return; }
            aggregate.identities.set(path, identity);
        }

        target[path] = this._buildEntry(valuesField, attributePath, definition);
    }

    private _buildEntry(valuesField: IDynamicValuesField, attributePath: string, definition: Record<string, unknown>): ISchema[string] {
        const label = `{{t(${valuesField.label})}} - {{t(${String(definition.label ?? attributePath)})}}`;
        return {
            type: "field",
            fieldType: "block",
            name: `${valuesField.key}/${attributePath.replace(/\./g, "/")}`,
            label,
            bundle: BUNDLE,
            optional: true,
            fields: getFiltersForField({ ...(definition as unknown as IField), label }, "form"),
            defaultInputWidget: CONDITION_WIDGET,
        } as ISchema[string];
    }

    private _dependOn(aggregatedEntityKey: string, cacheKey: string): void {
        let dependents = this._dependents.get(aggregatedEntityKey);
        if (!dependents) {
            dependents = new Set();
            this._dependents.set(aggregatedEntityKey, dependents);
        }
        dependents.add(cacheKey);

        if (this._subscribed.has(aggregatedEntityKey)) { return; }
        this._subscribed.add(aggregatedEntityKey);
        const [bundle, entity] = aggregatedEntityKey.split("/");
        // A definition edit on ANY aggregated record re-derives the offer on
        // the next filter-schema request instead of per filter-open rebuilds.
        EventLogService.getInstance().on(["content", bundle, entity], ["update", "create", "delete"], () => {
            for (const dependent of this._dependents.get(aggregatedEntityKey) ?? []) {
                this._aggregateCache.delete(dependent);
            }
        });
    }
}

export default DynamicFilterSchemaService;
