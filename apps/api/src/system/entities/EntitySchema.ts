import type { IValues } from "../fields/BaseCollection.js";
import type { IEntity } from "./Entity.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import FieldService from "../fields/FieldService.js";
import Schema from "../schemas/Schema.js";
import Entity from "./Entity.js";
import { getFieldInstance } from "../fields/fields/index.js";

/**
 * A Schema that handles entity data structure
 *
 * @export
 * @class EntitySchema
 * @extends {Schema}
 */
export default class EntitySchema extends Schema {

    constructor() {
        super("Entity");

        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        const nameDef = FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")).getDefinition();
        this.setField("name", getFieldInstance({ ...nameDef, options: { ...nameDef.options } }));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "description")));
        this.setField("fields", FieldService.getInstance().getFieldById("Field__keyValue.603fa96c6b1f762929c58e62"));
        this.setField("tenantScoped", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "entityTenantScoped")));
        this.setField("versionSnapshot", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "versionSnapshot")));
    }

    /**
     *  Builds an Entity instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Entity}
     * @memberof EntitySchema
     */
    build(data: IEntity, dataBeforeUpdate?: IValues): Entity {
        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new Entity(fieldsValues.values as IEntity, this);
    }
}