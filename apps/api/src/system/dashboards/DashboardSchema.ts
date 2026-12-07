import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IDashboard } from "./Dashboard.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Schema from "../schemas/Schema.js";
import Dashboard from "./Dashboard.js";
import FieldService from "../fields/FieldService.js";
import { getFieldInstance } from "../fields/fields/index.js";
import { FEATURE_KEY } from "herp-types";

/**
 * @file The schema of a dashboard configuration. Its build passes the validation options on (e.g. a build
 * without defaults for a configuration's save-back).
 *
 * `feature` is the protected system field right after `bundle`. It names the feature of its bundle
 * the dashboard belongs to, and a document of the core holds no such key. A load keeps the key, and
 * an update never changes a stored value.
 */

/**
 * Schema for the Dashboard BaseCollection. Mirrors `DisplaySchema` but
 * omits the `entity` field — dashboards aren't bound to any entity.
 */
export default class DashboardSchema extends Schema {

    constructor() {
        super("Dashboard");

        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        this.setField(FEATURE_KEY, FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", FEATURE_KEY)));
        const nameDef = FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")).getDefinition();
        this.setField("name", getFieldInstance({ ...nameDef, options: { ...nameDef.options, prefix: "dashboard" } }));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "description")));

        // loading a configuration like a yml to build schema
        this.setField("layouts", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "layouts")));
    }

    /**
     * Builds a Dashboard instance containing this schema and the given data.
     */
    build(data: IDashboard, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): Dashboard {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        return new Dashboard(fieldsValues.values as IDashboard, this);
    }
}
