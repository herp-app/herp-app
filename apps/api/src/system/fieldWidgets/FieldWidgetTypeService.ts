import _ from 'lodash';
import type { IListFilter, IListResponse, IListSort } from "../utils/query/IQuery.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";
import FieldWidgetType from "./FieldWidgetType.js";
import FieldWidgetTypeSchema from "./FieldWidgetTypeSchema.js";
import widgetList from './widgetTypes/index.js';

/**
 * Service singleton to work with layouts
 *
 * @class FieldWidgetService
 */
class FieldWidgetTypeService {
    private static instance: FieldWidgetTypeService;

    private _widgetTypes: Array<FieldWidgetType> = [];

    public static getInstance(): FieldWidgetTypeService {
        if (!FieldWidgetTypeService.instance) {
            FieldWidgetTypeService.instance = new FieldWidgetTypeService();
        }

        return FieldWidgetTypeService.instance;
    }

    private constructor() {
        // Load system widgetTypes
        for (const configuration of widgetList) {
            const schema = new FieldWidgetTypeSchema();
            let newWidget = schema.build(configuration);
            this._widgetTypes.push(newWidget);
        }
    }

    /**
     * Nothing to reload — and emphatically not {@link rebuildRegistry}.
     *
     * The widget types are code, not configuration: the constructor builds them from the static
     * `widgetList` and `init()` does nothing. Emptying the registry and re-running init() would
     * therefore empty it for good, and the field widgets that resolve their type through it would
     * fail to build from then on — for the life of the process, since nothing here reads a file that
     * could put them back.
     *
     * Kept as a method rather than left out so the reload sequence stays a complete mirror of the
     * boot sequence, and so the next person to add one here reads this first.
     */
    public async reload(): Promise<void> {
        // Intentionally empty.
    }

    public async init() {
        
    }


    /**
     * Returns a field widget type with a specific id
     *
     * @return {*}  {Array<FieldWidgetType>}
     * @memberof FieldWidgetService
     */
    getFieldWidgetTypeById(id: string): FieldWidgetType {
        return this._widgetTypes.find(widget => widget._hid.toString() === id.toString());
    }

    /**
     * Returns all available widgets
     *
     * @return {*}  {Array<FieldWidgetType>}
     * @memberof FieldWidgetService
     */
     getFieldWidgetTypes(args?: { 
        limit?: number; 
        skip?: number; 
        sort?: IListSort; 
        filter?: IListFilter; 
     }): IListResponse<FieldWidgetType> {
        if (args) {        
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });

            let query = new Query(queryParams.filter);
            let cursor = query.find<FieldWidgetType>(this._widgetTypes);
            
            const count = query.find(this._widgetTypes).count();
            
            cursor.sort(queryParams.sort)
            .skip(queryParams.skip)
            .limit(queryParams.limit);
            
            const list = cursor.all();

            return {
                data: list,
                length: count,
            };
        }

        return {
            data: this._widgetTypes,
            length: this._widgetTypes.length,
        };
    }

}

// Singleton export
export default FieldWidgetTypeService;