import type { IPermission, IRole as IRoleBase } from "herp-types";
import type { MakeHidOptional, OverrideKeys } from "../utils/TypescriptHelpers.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Content from "../content/Content.js";
import ContentSchema from "../content/ContentSchema.js";
import PermissionSchemaDefinition from "../permissions/PermissionSchemaDefinition.js";


export interface IRole extends OverrideKeys<IRoleBase, {
    permissions: Array<MakeHidOptional<IPermission>>;
}> {}

const sysConf = SystemConfigurationService.getInstance();

// Title
sysConf.setConfiguration({
    configuration: {
        _hid: "Field__string.607426500daaf61235640a0f",
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "roleTitle",
        fieldType: "string",
        label: "Role title",
        description: "Title of the role",
    },
    protectedFields: []
});

//  Permission
sysConf.setConfiguration({
    configuration: {
        _hid: "Field__multiple.60743fc177865212c18c9e66",
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "rolePermissions",
        fieldType: "multiple",
        label: "Permissions",
        description: "Permissions of this role. All permissions listed in here permits the role for this action.",
        optional: true,
        items:  {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "items",
            fieldType: "document",
            label: "Permission",
            fields: PermissionSchemaDefinition,
        }
    },
    protectedFields: []
});

// Types
sysConf.setConfiguration({
    configuration: {
        _hid: "Field__enumeration.60743fbd64251812b45b2a4c",
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "roleType",
        fieldType: "enumeration",
        label: "Role Type",
        description: "Should be a enumeration field but this does not exists atm. Values are: system|custom|user|microservice",
        items: {
            custom: "Custom",
            system: "System",
            user: "User Role",
            microservice: "Microservice",
        }
    },
    protectedFields: []
});

// Roles Entity
sysConf.setConfiguration({
    configuration: {
        _hid: "Entity.60225c9b8f3aa8490fd94884",
        type: "entity",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "roles",
        label: "Role",
        description: "Roles to manage access rights.",
        fields: {
            title: sysConf.getHid("field", "system", "roleTitle"),
            type: sysConf.getHid("field", "system", "roleType"),
            permissions: sysConf.getHid("field", "system", "rolePermissions"),
        },
    },
    protectedFields: [
        "type",
        "bundle",
        "name",
    ]
});


/**
 * A Content that contains generic data and the schema
 *
 * @export
 * @class Content
 * @extends {BaseCollection}
 */
export default class Role extends Content {

    public title: IRole["title"];
    public type: IRole["type"];
    public permissions: IRole["permissions"];

    constructor(values: IRole, schema: ContentSchema) {
        super({
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            entity: "roles",
            values: values,
        }, schema);

        this.title = values.title;
        this.type = values.type;
        this.permissions = values.permissions;
    }
}