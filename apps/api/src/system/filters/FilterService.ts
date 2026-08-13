import type { IFilter } from "./Filter.js";
import type { ResolverContext } from "herp-expressions";
import { hasExpressions, resolve as resolveExpression } from "herp-expressions";
import Schema from "../schemas/Schema.js";
import ContextService from "../contexts/ContextService.js";
import FilterFormSchema from "./FilterFormSchema.js";
import FilterSchema from "./FilterSchema.js";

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