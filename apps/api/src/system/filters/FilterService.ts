import Schema from "../schemas/Schema.js";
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