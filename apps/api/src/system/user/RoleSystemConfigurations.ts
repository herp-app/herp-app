import SystemConfigurationService from "../configurations/SystemConfigurationService.js";



export default function roleSystemConfiguration() {
    
    const sysConf = SystemConfigurationService.getInstance();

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
            parents: ["Menu.6398278ede9e82464566f75f"],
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
                    layout: "Layout.60866b7a6a08f4edbfecbd62", // three column layout
                    elements: [
                        {
                            element: sysConf.getHid("field", "system", "roleTitle"),
                            region: "middle"
                        },
                        {
                            element: sysConf.getHid("field", "system", "roleType"),
                            region: "middle"
                        },
                        {
                            element: sysConf.getHid("field", "system", "rolePermissions"),
                            region: "middle"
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
            parents: ["Menu.613609d66619c67d94d1e623"],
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
            parents: ["Menu.613609d66619c67d94d1e623"],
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