import type { IFilter } from "./Filter.js";
import type { ResolverContext } from "herp-expressions";
import { hasExpressions, resolve as resolveExpression } from "herp-expressions";
import Schema from "../schemas/Schema.js";
import ContextService from "../contexts/ContextService.js";
import FilterFormSchema from "./FilterFormSchema.js";
import FilterSchema from "./FilterSchema.js";

/**
 * @file The filter schemas of every schema, built once per schema name and kept: building a
 * request filter, and the filter form of a view. A rebuilt content schema (a field added or removed
 * at runtime) drops its filter schemas through `forget`, so they follow its fields.
 */

class FilterService {
    private static instance: FilterService;

    private _filterSchemas: FilterSchema[] = [];
    private _filterFormSchemas: FilterFormSchema[] = [];

    private constructor() {}

    public static getInstance(): FilterService {
        if (!FilterService.instance) {
            FilterService.instance = new FilterService();
        }

        return FilterService.instance;
    }
    
    public getFilterSchema(schema: Schema): FilterSchema {
        const schemaFromCache = this._filterSchemas.find(s => s.name === "Filter" + schema.name);
        if (schemaFromCache) {
            return schemaFromCache;
        }

        const filterSchema = new FilterSchema(schema);
        this._filterSchemas.push(filterSchema);
        return filterSchema;
    }

    /**
     * Drops the filter schemas built from the schema of that name. Called when a content schema is
     * rebuilt: the cached filter schema would still know only the old fields, and a condition on a
     * new one would be left out of every filter without a word — which widens the filter.
     */
    public forget(schemaName: string): void {
        this._filterSchemas = this._filterSchemas.filter((schema) => schema.name !== "Filter" + schemaName);
        this._filterFormSchemas = this._filterFormSchemas.filter((schema) => schema.name !== "FilterForm" + schemaName);
    }

    /**
     * Build a query filter from a mask, first resolving any herp-expressions in
     * the filter VALUES (e.g. `{ deliveryDate: { $gt: "{{date(now-5y)}}" } }`).
     *
     * Expressions must be resolved BEFORE the FilterSchema validates the value —
     * a raw `{{…}}` would fail the field's own validation (e.g. the ISO-date
     * check). Generic on purpose: any caller applying a stored filter that may
     * contain expressions (timeline sources, view filters, …) can use this.
     * Defaults to the system resolver context (date / serverConfig); pass a
     * richer context to also resolve `{{context(…)}}` keys.
     */
    public buildResolved(schema: Schema, filterMask: IFilter, resolverContext?: ResolverContext): ReturnType<FilterSchema["build"]> {
        const ctx = resolverContext ?? ContextService.getInstance().getSystemResolverContext();
        const resolvedMask: IFilter = { ...filterMask, fields: this._resolveExpressions(filterMask.fields, ctx) as IFilter["fields"] };
        return this.getFilterSchema(schema).build(resolvedMask);
    }

    /** Deep-resolve every herp-expression string inside a filter's fields tree. */
    private _resolveExpressions(value: unknown, ctx: ResolverContext): unknown {
        if (typeof value === "string") {
            return hasExpressions(value) ? resolveExpression(value, ctx) : value;
        }
        if (Array.isArray(value)) {
            return value.map(item => this._resolveExpressions(item, ctx));
        }
        if (value && typeof value === "object") {
            const out: Record<string, unknown> = {};
            for (const [key, item] of Object.entries(value)) {
                out[key] = this._resolveExpressions(item, ctx);
            }
            return out;
        }
        return value;
    }

    public getFilterFormSchema(schema: Schema): FilterFormSchema {
        const schemaFromCache = this._filterSchemas.find(s => s.name === "FilterForm" + schema.name);
        if (schemaFromCache) {
            return schemaFromCache;
        }

        const filterSchema = new FilterFormSchema(schema);
        this._filterFormSchemas.push(filterSchema);
        return filterSchema;
    }
}

export default FilterService;