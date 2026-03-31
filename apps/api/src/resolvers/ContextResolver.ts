import type { IContext, IContextData } from "../system/contexts/Context.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import type ContextDocument from "../system/contexts/ContextDocument.js";
import type { IPatchClient } from "herp-types";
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
    public updateContext(contextId: string, data: IContextData, user: User) {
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

        contextDoc.patch(patch, user);
        return contextDoc.document;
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
