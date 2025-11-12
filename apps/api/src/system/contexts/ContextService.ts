import type { IContext } from "./Context.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import Context from "./Context.js";
import _ from 'lodash';
import SchemaService from "../schemas/SchemaService.js";
import Filter from "../filters/Filter.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";

class ContextService {
    private static instance: ContextService;

    private _contexts: Array<Context> = [];

    public static getInstance(): ContextService {
        if (!ContextService.instance) {
            ContextService.instance = new ContextService();
        }

        return ContextService.instance;
    }

    private constructor() {}

    public async init() {

    }

    /**
     * Creates a new context
     *
     * @param {IContext} contextConfiguration
     * @return {*}  {Promise<Context>}
     * @memberof ContextService
     */
    public async createContext(contextConfiguration: IContext): Promise<Context> {
        const schema = SchemaService.getInstance().getSchema("context");
        const newContext = schema.build(contextConfiguration);

        const existingContextArrayIndex = this._contexts.findIndex(context => context._hid.toString() === contextConfiguration._hid.toString()); // _hid property has to be unique

        if (existingContextArrayIndex < 0) {
            this._contexts.push(newContext);

            return newContext;
        } else {
            throw new Error(`The Context ${newContext._hid} can not be created. The context already exists.`);
        }
    }

    /**
     * Removes a context by id
     *
     * @param {string} id
     * @return {*}  {Promise<Context>}
     * @memberof ContextService
     */
    public async clearContext(id: string): Promise<Context> {
        const index = this._contexts.findIndex(context => context._hid.toString() === id);
        if (index >= 0) {
            let context = this._contexts[index];
            this._contexts.splice(index, 1);
            return context;
        }
    }


    /**
     * Updates an existing context
     *
     * @param {IContext} contextConfiguration
     * @return {*}  {Promise<Context>}
     * @memberof ContextService
     */
    public async updateContext(id: string, contextConfiguration: IContext): Promise<Context> {

        const existingContextArrayIndex = this._contexts.findIndex(context => context._hid.toString() === id); // name property has to be unique

        if (existingContextArrayIndex >= 0) {
            this._contexts[existingContextArrayIndex] = this._contexts[existingContextArrayIndex].schema.build(contextConfiguration, this._contexts[existingContextArrayIndex].values);

            return this._contexts[existingContextArrayIndex];
        } else {
            throw new Error(`The Context ${contextConfiguration.name} with the id ${id} does not exist.`);
        }
    }



    /**
     * Returns a contexts with a specific id
     *
     * @return {*}  {Array<Context>}
     * @memberof ContextService
     */
    getContextById(id: string): Context {
        return this._contexts.find(context => context._hid.toString() === id);
    }


    /**
     * Returns all available contexts
     *
     * @return {*}  {Array<Context>}
     * @memberof ContextService
     */
    getContexts(args?: { 
        limit?: number; 
        skip?: number; 
        sort?: IListSort; 
        filter?: Filter,  
    }): IListResponse<Context> {
        if (args) {        
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });

            const filter = queryParams.filter instanceof Filter ? queryParams.filter.getValuesSave() : {fields: {}, _hid: ""};
            let query = new Query(filter.fields);
            const contextsRaw = this._contexts.map(c => c.getValuesSave());  // To get filter work we need extracted raw values
            let cursor = query.find<IContext>(contextsRaw);
            const count = query.find(contextsRaw).count();
            
            cursor.sort(queryParams.sort)
            .skip(queryParams.skip)
            .limit(queryParams.limit);
            
            const list = cursor.all();

            return {
                data: _.intersectionWith(this._contexts, list, (a, b) => a._hid.toString() === b._hid.toString()),  // filter from result to return real instance
                length: count,
            };
        }

        return {
            data: this._contexts,
            length: this._contexts.length,
        };
    }
}

export default ContextService;