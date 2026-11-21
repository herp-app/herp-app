import type { IContext } from "./Context.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import type { ResolverContext } from "herp-expressions";
import { resolveContextValue, type ContextData } from "herp-context";
import _ from 'lodash';
import Filter from "../filters/Filter.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";
import { getConfigurationValues } from "../../serverconfig/index.js";
import ContextDocument from "./ContextDocument.js";

/**
 * @file Registry of the named context documents and the system resolver context (date, server
 * configuration) every server-side expression resolution starts from.
 */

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
        // No counters: resolving an expression never draws a number. Generated values draw theirs
        // in the preparation pass of the write that stores them (CounterService).
        return {
            currentDate: new Date(),
            serverConfig: getConfigurationValues() as Record<string, unknown>,
        };
    }

    /**
     * A ResolverContext bound to a named context document, so `{{context(KEY:path)}}`
     * resolves server-side against that context's data — the SAME data the FE
     * publishes/reads over `/context/<name>`. The backend half of the FE/BE-
     * isomorphic context resolution (resolveContextValue is the shared
     * implementation from herp-context).
     *
     * Use for jobs/apps that resolve expressions in the scope of a specific
     * context (e.g. a workflow run): pass it via
     * `schema.build(data, old, { resolverContext })`. Absent key/value ⇒ the
     * expression's fallback, exactly like the FE.
     */
    buildResolverContext(contextName: string): ResolverContext {
        const data = (this.getContextById(contextName)?.document?.data ?? {}) as unknown as ContextData;
        return {
            ...this.getSystemResolverContext(),
            resolvePath: (contextKey: string, path: string): unknown => resolveContextValue(data, contextKey, path),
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

            const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : {fields: {}, _hid: ""};
            const query = new Query(filter.fields);
            const contextsRaw = allContexts.map(c => c.document);
            const count = query.find(contextsRaw).count();

            const byHid = new Map<string, ContextDocument>();
            for (const c of allContexts) { byHid.set(c.name, c); }

            const sorted = query.find<IContext>(contextsRaw)
                .sort(queryParams.sort)
                .skip(queryParams.skip)
                .limit(queryParams.limit)
                .all();

            const data: ContextDocument[] = [];
            for (const raw of sorted) {
                const hid = (raw as IContext)._hid;
                if (!hid) { continue; }
                const c = byHid.get(String(hid));
                if (c) { data.push(c); }
            }

            return {
                data,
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