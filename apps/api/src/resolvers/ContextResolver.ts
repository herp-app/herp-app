import type { IContext, IContextData} from "../system/contexts/Context.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import ContextService from "../system/contexts/ContextService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import _ from 'lodash';
import ContextSchema from "../system/contexts/ContextSchema.js";
import ReferenceValue from "../system/fields/fields/ReferenceValue.js";
import FilterService from "../system/filters/FilterService.js";

const permissionRead = PermissionService.getInstance().createPermission({
    label: "Use a Context",
    type: "allow",
    schema: `Context`,
    actions: ["use"]
});


/**
 * Service singleton to work with contexts
 *
 * @class ContextService
 */
class ContextResolver {
    private static instance: ContextResolver;

    private _contextUpdateListener: {[key: string]: Array<(context: IContext, source?: string) => void>} = {};
    
    /**
     * Creates an instance of ContextService.
     * @memberof ContextService
     */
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
     * Creates a Context
     *
     * @param {IContext} context
     * @param {User} user
     * @return {*}  {Promise<Context>}
     * @memberof ContextResolver
     */
    public async createContext(context: Pick<IContext, "data" | "root">, owner: User, user?: User): Promise<IContext> {
        
        // get schema with permissions
        const schema = new ContextSchema();
        const contextToCreate = schema.build({
            ...context,
            data: {
                ...context.data,
                ...context.root ? {
                    user: {
                        values: owner.getValuesSave(),
                        schema: owner.schema.getDefinition(),
                    },
                } : context.data,
            } as IContextData,
            type: "context",
            owner: new ReferenceValue<"User">(owner._hid),
            createdBy: new ReferenceValue<"User">(user ? user._hid : owner._hid),
            createdAt: new Date(),
            updatedBy: new ReferenceValue<"User">(user ? user._hid : owner._hid),
            updatedAt: new Date(),
        });
        const contextToReturn = await ContextService.getInstance().createContext(contextToCreate.values as IContext);
        this._contextUpdateListener[contextToReturn._hid.toString()] = [];

        // Trigger events
        // SocketService.getInstance().getNamespace("events").sendEvent({eventName: "contexts:update", payload: new Date()});

        return contextToReturn.getValuesSave();
    }


    /**
     * Clears all data values from a contexts
     * @param contextId 
     * @param user 
     * @returns 
     */
    public async clearContext(contextId: string, user: User): Promise<IContext> {
        const context = await ContextService.getInstance().getContextById(contextId);
        if (!context) {
            throw new Error("Context not found");
        }
        const output = context.getValuesSave();

        if (context.owner.toString() !== user._hid.toString()) {
            throw new Error("Not your context");
        }

        await ContextService.getInstance().clearContext(contextId);
        
        delete this._contextUpdateListener[contextId];

        return output;
    }


    /**
     * change the data values of a specific context
     * @param contextId 
     * @param data 
     * @returns 
     */
    public async updateContext(contextId: string, data: IContext["data"], user: User, source?: string) {
        const oldContext = await ContextService.getInstance().getContextById(contextId);
        if (!oldContext) {
            return;
        }

        if (oldContext.owner.toString() !== user._hid.toString()) {
            return;
        }
        
        const context = await ContextService.getInstance().updateContext(
            contextId, 
            {
                ...oldContext.getValuesSave(),
                data
            }
        );

        // Call event listeners
        for (const listener of this._contextUpdateListener[contextId]) {
            listener(context.getValuesSave() , source);
        }

        return context.getValuesSave();
    }


    /**
     * Returns all contexts of a user
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Array<Entity>>}
     */
    public async getContexts(args: {
        user: User;
        filter?: IFilter<IContext>, 
        limit?: number; 
        skip?: number; 
        sort?: IListSort;
    }): Promise<IListResponse<IContext>> {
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

        const contexts = ContextService.getInstance().getContexts({filter, limit, skip, sort});
        // const contextsList = await Promise.all(contexts.data.map(async item => await populateByLevel({data: item}) as IContext));
        const contextsList = contexts.data.map(context => context.getValuesSave());
        return {
            data: _.compact(contextsList),
            length: contexts.length,
        };
    }


    onUpdate(id: string, listener: (context: IContext) => void) {
        if (!this._contextUpdateListener[id]) {
            return;
        }

        const exists = this._contextUpdateListener[id].find(func => func === listener);

        if (!exists) {
            this._contextUpdateListener[id].push(listener);
        }
    }

    offUpdate(id: string, listener: (context: IContext) => void) {
        if (!this._contextUpdateListener[id]) {
            return;
        }

        const foundIndex = this._contextUpdateListener[id].findIndex(func => func === listener);

        if (foundIndex >= 0) {
            this._contextUpdateListener[id].splice(foundIndex, 1);
        }

    }

}

export default ContextResolver;
