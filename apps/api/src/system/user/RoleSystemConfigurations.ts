import type { ILayout } from "../layout/Layout.js";
import { defaultSidebarRail } from "herp-types";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import PermissionSchemaDefinition from "../permissions/PermissionSchemaDefinition.js";

/**
 * @file The system configurations of roles: the entity, its fields, the form with its own layout
 * and the views. Each placement of the form carries its stable id.
 */



export default function roleSystemConfiguration() {

    const sysConf = SystemConfigurationService.getInstance();

    // ── Role entity & field definitions (moved from Role.ts to avoid top-level side effects) ──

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
            description: "Should be a enumeration field but this does not exists atm. Values are: system|custom|user|app",
            items: {
                custom: "Custom",
                system: "System",
                user: "User Role",
                app: "App",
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
            disableTenantScope: true,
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

    // ── End role entity & field definitions ──

    // User Table View
    sysConf.setConfiguration({
        configuration: {
            _hid: "View.61360111e89a107a3038b3bc",
            type: "view",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "rolesList",
            label: "Roles",
            description: "List of all roles",
            entity: "Entity.60225c9b8f3aa8490fd94884",
            actions: [
                "Menu.613609fc67c4057dca6da229",
            ],
            viewType: {
                table: {
                    columns: [
                        {
                            field: sysConf.getHid("field", "system", "roleTitle"),
                            sortable: true,
                        },
                        {
                            field: sysConf.getHid("field", "system", "roleType"),
                            sortable: true,
                        },
                        {
                            field: "Field__reference.6075957b7867c07d94d7c841",
                            sortable: true,
                        },
                        {
                            field: "Field__date.6075958f7f15687dd627c75e",
                            sortable: true,
                        },
                    ],
                    rowActions: [
                        "Menu.61360a1fc701e97dde67f583",
                    ]
                }
            }
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
            "entity",
        ],
    });

    // Menu Role Table
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.613609d66619c67d94d1e623",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Roles",
            name: "roles",
            icon: "groups3",
            parent: "Menu.6398278ede9e82464566f75f",
            action: {
                link: "View.61360111e89a107a3038b3bc",
            }
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
            "link",
        ],
    });



    // Role Layout: title and type in the key-facts strip, the permission matrix as a full width card.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Layout.6b2247648ff8d6356320922e",
            type: "layout",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "role_form",
            label: "Role",
            description: "Title and type as key facts, the permissions over the full width",
            template: false,
            root: {
                id: "root",
                layout: "stack",
                gap: "md",
                elements: [
                    {
                        wrapper: {
                            id: "key-facts",
                            props: {
                                variant: "strip",
                                region: {
                                    id: "region-facts",
                                    layout: "stack",
                                    elements: [
                                        { slot: { id: "facts", layout: "grid", gap: "none", minColumnWidth: 220 } },
                                    ],
                                },
                            },
                        },
                    },
                    {
                        fieldset: {
                            id: "fieldset-permissions",
                            props: {
                                label: "Permissions",
                                icon: "lock",
                                variant: "card",
                                collapsible: false,
                                defaultOpen: true,
                                region: {
                                    id: "region-permissions",
                                    layout: "stack",
                                    elements: [
                                        { slot: { id: "permissions" } },
                                    ],
                                },
                            },
                        },
                    },
                ],
            },
            sidebarRail: defaultSidebarRail(),
        } as ILayout,
        protectedFields: ["root", "sidebarRail"],
    });

    // Role Form
    sysConf.setConfiguration({
        configuration: {
            _hid: "Form.613609587a680f7d55961f4a",
            type: "form",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "usersForm",
            label: "User",
            entity: "Entity.60225c9b8f3aa8490fd94884",
            layouts: [
                {
                    layout: "Layout.6b2247648ff8d6356320922e", // role layout
                    slots: [
                        {
                            element: { field: { fieldReference: sysConf.getHid("field", "system", "roleTitle") } },
                            _hid: "Item.6aff149853382778ba4fbbb4",
                            slotId: "facts"
                        },
                        {
                            element: { field: { fieldReference: sysConf.getHid("field", "system", "roleType") } },
                            _hid: "Item.6aff1498340b3dbf964dfb4a",
                            slotId: "facts"
                        },
                        {
                            element: { field: { fieldReference: sysConf.getHid("field", "system", "rolePermissions") } },
                            _hid: "Item.6aff1498799165548b6f9815",
                            slotId: "permissions"
                        },
                    ]
                }
            ]
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
            "entity",
        ],
    });

    // Menu Role Add
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.613609fc67c4057dca6da229",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Role Add",
            name: "roleAdd",
            parent: "Menu.613609d66619c67d94d1e623",
            hiddenInLeftSidebar: true,
            action: {
                link: "Form.613609587a680f7d55961f4a",
            },
            icon: "add",
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
            "link",
        ],
    });

    // Menu Role Edit
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.61360a1fc701e97dde67f583",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Role Edit",
            name: "roleEdit",
            parent: "Menu.613609d66619c67d94d1e623",
            hiddenInLeftSidebar: true,
            action: {
                edit: "Form.613609587a680f7d55961f4a",
            },
            icon: "edit",
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
            "link",
        ],
    });

}