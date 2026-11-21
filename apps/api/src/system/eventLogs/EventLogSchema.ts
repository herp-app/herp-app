import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IValues } from "../fields/BaseCollection.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import FieldService from "../fields/FieldService.js";
import Schema from "../schemas/Schema.js";
import FieldString from "../fields/fields/FieldString.js";
import FieldMultiple from "../fields/fields/FieldMultiple.js";
import FieldDocument from "../fields/fields/FieldDocument.js";
import type { IEventLog } from "./EventLog.js";
import EventLog from "./EventLog.js";

/**
 * @file The schema of an event log entry. Its build passes the validation options on (e.g. a build
 * without defaults for a configuration's save-back).
 */

/**
 * A Schema that handles EventLog data structure
 *
 * @export
 * @class EventLogSchema
 * @extends {Schema}
 */
export default class EventLogSchema extends Schema {

    constructor() {
        super("EventLog");

        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("name", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")));
        this.setField("createdAt", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "createdAt")));

        this.setField("action", new FieldString({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "action",
            label: "Action",
            description: "Performed action of the EventLog",
            optional: true,
        }));

        this.setField("source", new FieldMultiple({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "source",
            label: "Source",
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "string",
                name: "segment",
                label: "Source segment",
            },
        },));

        this.setField("payload", new FieldDocument({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "document",
            name: "path",
            label: "Field Path",
            optional: true,
            fields: {
                content: {
                    type: "field",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "string",
                    name: "content",
                    label: "Content",
                    description: "Related content firing the EventLog",
                    optional: true,
                },
                data: {
                    type: "field",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "unknown",
                    name: "data",
                    label: "Data",
                    optional: true,
                }
            },
        },));
    }

    /**
     *  Builds an EventLog instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {EventLog}
     * @memberof EventLogSchema
     */
    build(data: IEventLog, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): EventLog {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        return new EventLog(fieldsValues.values as IEventLog, this);
    }



}