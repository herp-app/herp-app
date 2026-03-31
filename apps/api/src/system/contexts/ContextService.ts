import type { IContext } from "./Context.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import type { ResolverContext } from "herp-expressions";
import _ from 'lodash';
import Filter from "../filters/Filter.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";
import { getConfigurationValues } from "../../serverconfig/index.js";
import IndexProvider from "../utils/indexProvider/index.js";
import ContextDocument from "./ContextDocument.js";

class ContextService {
    private static instance: ContextService;

    private _contexts: Map<string, ContextDocument> = new Map();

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
     * Creates a new context as a SharedDocument
     */
    public createContext(name: string): ContextDocument {
        if (this._contexts.has(name)) {
            return this._contexts.get(name);
        }

        const doc = new ContextDocument(name);

        doc.onDelete(() => {
            this._contexts.delete(name);
        });

        this._contexts.set(name, doc);
        return doc;
    }

    /**
     * Removes a context by id
     */
    public clearContext(id: string) {
        const doc = this._contexts.get(id);
        if (doc) {
            doc.delete();
        }
    }

    /**
     * Returns a context by id
     */
    getContextById(id: string): ContextDocument | undefined {
        return this._contexts.get(id);
    }


    /**
     * Returns the system-level ResolverContext with date and server configuration.
     * Decoupled from Schema so any caller can use it for expression resolution.
     */
    getSystemResolverContext(): ResolverContext {
        return {
            currentDate: new Date(),
            serverConfig: getConfigurationValues() as Record<string, unknown>,
            indexResolver: (indexName: string): number => {
                IndexProvider.registerIndex(indexName);
                return IndexProvider.indexUp(indexName).value;
            },
        };
    }

    /**
     * Returns all available contexts
     */
    getContexts(args?: {
        limit?: number;
        skip?: number;
        sort?: IListSort;
        filter?: Filter,
    }): IListResponse<ContextDocument> {
        const allContexts = Array.from(this._contexts.values());

        if (args) {
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });

            const filter = queryParams.filter instanceof Filter ? queryParams.filter.getValuesSave() : {fields: {}, _hid: ""};
            let query = new Query(filter.fields);
            const contextsRaw = allContexts.map(c => c.document);
            let cursor = query.find<IContext>(contextsRaw);
            const count = query.find(contextsRaw).count();

            cursor.sort(queryParams.sort)
            .skip(queryParams.skip)
            .limit(queryParams.limit);

            const list = cursor.all();

            return {
                data: _.intersectionWith(allContexts, list, (a, b) => a.name === (b as IContext)._hid?.toString()),
                length: count,
            };
        }

        return {
            data: allContexts,
            length: allContexts.length,
        };
    }
}

export default ContextService;