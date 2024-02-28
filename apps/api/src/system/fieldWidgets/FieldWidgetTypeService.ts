import * as _ from 'lodash';
import { IListFilter, IListResponse, IListSort } from "../utils/query/IQuery";
import { buildQueryParameters } from "../utils/query/QueryUtils";
import { Query } from "mingo";
import FieldWidgetType, { IFieldWidgetType } from "./FieldWidgetType";
import FieldWidgetTypeSchema from "./FieldWidgetTypeSchema";
import fields from '../fields/fields';
import widgetList from './widgetTypes';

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
            let cursor = query.find(this._widgetTypes);
            
            const count = query.find(this._widgetTypes).count();
            
            cursor.sort(queryParams.sort)
            .skip(queryParams.skip)
            .limit(queryParams.limit);
            
            const list = cursor.all() as Array<FieldWidgetType>;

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