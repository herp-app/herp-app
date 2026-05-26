import type { IEventLog as IEventLogBase } from "herp-types";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import EventLogSchema from "./EventLogSchema.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";

export interface IEventLog extends OverrideKeys<IEventLogBase, {
    payload: {
        content: string  | ReferenceValue<"Bundle">;
    } 
}> {}
/**
 * An EventLog that contains data and the schema
 *
 * @export
 * @class EventLog
 * @extends {BaseCollection}
 */
export default class EventLog extends BaseCollection {

    public readonly name: string;
    public readonly action: string;
    public readonly source: string[];
    public readonly payload: IEventLog["payload"];
    public readonly createdAt: Date;

    declare protected _schema: EventLogSchema;
    declare protected _values: IEventLog;
    
    public get values(): IEventLog {
        return this._values;
    }

    constructor(values: IEventLog, schema: EventLogSchema) {
        super(values, schema);
        this.name = this.values.name;
        this.action = this.values.action;
        this.source = this.values.source;
        this.payload = this.values.payload;
        this.createdAt = new Date();
        this.values.createdAt = this.createdAt;
    }


    public get schema(): EventLogSchema {
        return this._schema;
    }

    getValuesSave(): IEventLog {
        return super.getValuesSave() as IEventLog;
    }
}