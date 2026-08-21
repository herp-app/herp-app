import type { IContext, IContextData } from "../system/contexts/Context.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import type ContextDocument from "../system/contexts/ContextDocument.js";
import type { IPatchClient } from "herp-types";
import type { ISchema } from "../system/schemas/ISchema.js";
import type { IValues } from "../system/fields/BaseCollection.js";
import ContextService from "../system/contexts/ContextService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import _ from 'lodash';
import ContextSchema from "../system/contexts/ContextSchema.js";
import FilterService from "../system/filters/FilterService.js";
import jsonPatch from "fast-json-patch";

const permissionRead = PermissionService.getInstance().createPermission({
    label: "Use a Context",
    type: "allow",
    schema: `Context`,
    actions: ["use"]
});


/**
 * Resolver for contexts. Contexts are now backed by SharedDocuments.
 */
class ContextResolver {
    private static instance: ContextResolver;

    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionRead);
    }

    public static getInstance(): ContextResolver {
        if (!ContextResolver.instance) {
            ContextResolver.instance = new ContextResolver();
        }

        return ContextResolver.instance;
    }


    /**
     * Creates a Context as a SharedDocument.
     * The root flag and initial data are set by the client via document-default.
     */
    public createContext(name: string): ContextDocument {
        return ContextService.getInstance().createContext(name);
    }


    /**
     * Clears a context
     */
    public clearContext(contextId: string, user: User) {
        const context = ContextService.getInstance().getContextById(contextId);
        if (!context) {
            throw new Error("Context not found");
        }

        ContextService.getInstance().clearContext(contextId);
    }


    /**
     * Updates a context's data via JSON Patch (like FormCollaboration's set-values).
     * Compares the current document with the incoming data and applies the diff.
     */
    public async updateContext(contextId: string, data: IContextData, user: User) {
        const contextDoc = ContextService.getInstance().getContextById(contextId);
        if (!contextDoc) {
            throw new Error("Context not found");
        }

        const currentDocument = contextDoc.document;
        const updatedDocument = { ...currentDocument, data };

        const operations = jsonPatch.compare(currentDocument, updatedDocument);
        if (operations.length === 0) {
            return contextDoc.document;
        }

        const patch: IPatchClient = {
            fromVersion: contextDoc.version,
            toVersion: contextDoc.version + 1,
            operations,
        };

        await contextDoc.patch(patch, user);
        return contextDoc.document;
    }


    /**
     * Server-side value-channel write: set `data[key]` of a (per-user) context
     * and broadcast it to the owner's connected clients. The code-level hook a
     * app or workflow uses to push a key (e.g. `hostContext.duplicate`) into
     * the exact context a user subscribes to — construct the id with
     * `contextName.forUser(...)`.
     *
     * Creates and initialises the context (owner-stamped) when it does not exist
     * yet; otherwise reuses `updateContext`'s JSON-Patch path. A context is
     * always bound to a user — `owner` is who created/owns it.
     */
    public async setContextValue(contextId: string, key: string, values: IValues, owner: User, schema?: ISchema): Promise<IContext | undefined> {
        const app = ContextService.getInstance();
        const existing = app.getContextById(contextId);

        if (!existing) {
            const created = app.createContext(contextId);
            created.setInitialDocument({
                _hid: contextId,
                owner: owner._hid.toString(),
                root: false,
                data: { [key]: { values, schema: schema ?? {} } },
            } as unknown as IContext);
            return created.document as IContext;
        }

        const current = existing.document as IContext;
        const currentData = (current.data ?? {}) as IContextData;
        const previousSchema = (currentData[key] as { schema?: ISchema } | undefined)?.schema;
        const nextData = {
            ...currentData,
            [key]: { values, schema: schema ?? previousSchema ?? {} },
        } as IContextData;
        return await this.updateContext(contextId, nextData, owner) as IContext;
    }


    /**
     * Returns all contexts of a user
     */
    public getContexts(args: {
        user: User;
        filter?: IFilter<IContext>,
        limit?: number;
        skip?: number;
        sort?: IListSort;
    }): IListResponse<ContextDocument> {
        const { user, limit, skip, sort } = args;

        const schema = new ContextSchema();

        const filterMask: IFilter = {
            _hid: "",
            fields: {
                ...args.filter?.fields ? args.filter.fields : {},
                owner: { "$eq": user._hid.toString()},
            }
        };
        let filter = FilterService.getInstance().getFilterSchema(schema).build(filterMask);

        return ContextService.getInstance().getContexts({filter, limit, skip, sort});
    }
}

export default ContextResolver;
