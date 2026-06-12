import type { IValues } from "../fields/BaseCollection.js";
import type { IEntity } from "./Entity.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import FieldService from "../fields/FieldService.js";
import Schema from "../schemas/Schema.js";
import Entity from "./Entity.js";
import FieldReference from "../fields/fields/FieldReference.js";
import { getFieldInstance } from "../fields/fields/index.js";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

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

        // Canonical view for a single document of this entity — used by menu-less
        // deep-links (e.g. opening a notification's source). Optional; when unset
        // the first registered Display is used. The entity form gives
        // `defaultMenu` a menu-tree picker via a component override.
        this.setField("defaultMenu", new FieldReference({
            type: "field",
            bundle: BUNDLE,
            fieldType: "reference",
            name: "defaultMenu",
            label: "Default menu",
            description: "Menu opened when deep-linking to a document of this entity",
            optional: true,
            reference: { type: "Menu" },
        }));
        this.setField("defaultDisplay", new FieldReference({
            type: "field",
            bundle: BUNDLE,
            fieldType: "reference",
            name: "defaultDisplay",
            label: "Default display",
            description: "Display used for a document of this entity when no default menu is set",
            optional: true,
            reference: { type: "Display" },
        }));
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