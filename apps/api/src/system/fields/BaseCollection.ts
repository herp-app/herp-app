import HerpId  from "../utils/idProvider/IdProvider";
import SchemaBase from "../schemas/SchemaBase";
import * as _ from "lodash";
import { IValues as IValuesBase } from "herp-types";
import { MakeHidOptional } from "../utils/TypescriptHelpers";

interface IValues extends MakeHidOptional<IValuesBase> {}

export { IValues };

/**
 *Class that holding a schema and a set of representing valid values
 *
 * @export
 * @class BaseCollection
 */
export default class BaseCollection {

    public readonly _hid: HerpId;
    protected _values: IValues;
    protected _schema: SchemaBase;


    /**
     * Creates an instance of BaseCollection.
     * @param {IValues} values the valid values to store in the instance
     * @param {SchemaBase} schema the schema describing the values to also store in the instance
     * @memberof BaseCollection
     */
    constructor(values: IValues, schema: SchemaBase) {
        
        if (values["_hid"] && typeof values._hid === "string") {
            this._hid = new HerpId(values._hid);
        }
        this._values = values;
        this._schema = schema;
    }

    /**
     * Get the id
     *
     * @readonly
     * @type {string}
     * @memberof BaseCollection
     */
    public get id() : HerpId {
        return this._hid;
    }


    public get schema(): SchemaBase {
        return this._schema;
    }

    public get values(): IValues {
        return _.cloneDeep(this._values);
    }

    public clone(): this {
        var copied = Object.assign(
            Object.create(
              Object.getPrototypeOf(this)
            ),
            this
          );
        
          return copied;
    }


    /**
     * returns the values as a simple javascript object without further functionality. Ideal to give away out of the system.
     *
     * @return {*}  {IValues}
     * @memberof BaseCollection
     */
    public getValuesSave(): IValues {
        const saveValues: {[key: string]: unknown} = JSON.parse(JSON.stringify(this._values));
        return Object.keys(saveValues).length > 0 ? saveValues : undefined;
    }

}