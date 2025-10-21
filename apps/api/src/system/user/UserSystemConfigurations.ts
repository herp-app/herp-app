import SystemConfigurationService from "../configurations/SystemConfigurationService.js";



export default function userSystemConfiguration() {
    
    const sysConf = SystemConfigurationService.getInstance();

    // User Table View
    sysConf.setConfiguration({
        configuration: {
            _hid: "View.6135e1880260d46b3aa0f7da",
            type: "view",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "usersList",
            label: "Users",
            description: "List of all users able to login",
            entity: "Entity.60225caf44a0b4492923d4f3",
            actions: [
                "Menu.6135ff3b9dc06a7883f17fa6",
            ],
            viewType: {
                table: {
                    columns: [
                        // real name
                        {
                            field: "Field__string.613731682a4f572e33758d22",
                            sortable: true,
                        },
                        // username
                        {
                            field: "Field__string.61372d863a3ab42bcec801a5",
                            sortable: true,
                        },
                        // email
                        {
                            field: "Field__string.607440215a461512f98b1a3c",
                            sortable: true,
                        },
                        // language
                        {
                            field: "Field__enumeration.60744674d910fa1620a17eb7",
                            sortable: true,
                        },
                        // roles
                        {
                            field: "Field__multiple.607445fcb2cf1a15b3ca6daa",
                            sortable: true,
                        },
                        // created by
                        {
                            field: "Field__reference.6075957b7867c07d94d7c841",
                            sortable: true,
                        },
                        // created at
                        {
                            field: "Field__date.6075958f7f15687dd627c75e",
                            sortable: true,
                        },
                    ],
                    rowActions: [
                        "Menu.61360078a81b3f799724cbf1",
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

    // Menu User Table
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.6398278ede9e82464566f75f",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "User & Roles",
            name: "usersAndRoles",
            parents: ["Menu.611b822edddd2e37591acf25"],
            action: {
                link: "View.6135e1880260d46b3aa0f7da",
            },
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
            "link",
        ],
    });

    // Menu User Table
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.611bbe7081f74a458fd2deaa",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Users",
            name: "users",
            icon: "group",
            parents: ["Menu.6398278ede9e82464566f75f"],
            action: {
                link: "View.6135e1880260d46b3aa0f7da",
            },
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
            "link",
        ],
    });



    // User Form
    sysConf.setConfiguration({
        configuration: {
            _hid: "Form.6135e6083239bb6ee38142c8",
            type: "form",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "usersForm",
            label: "User",
            entity: "Entity.60225caf44a0b4492923d4f3",
            layouts: [
                {
                    layout: "Layout.60866b7a6a08f4edbfecbd62", // three column layout
                    elements: [
                        // real name field
                        {
                            element: "Field__string.613731682a4f572e33758d22",
                            region: "middle"
                        },
                        // username field
                        {
                            element: "Field__string.61372d863a3ab42bcec801a5",
                            region: "middle"
                        },
                        // email field
                        {
                            element: "Field__string.607440215a461512f98b1a3c",
                            region: "middle"
                        },
                        // email password
                        {
                            element: "Field__password.60744519c1ee1614c73199e6",
                            region: "middle"
                        },
                        // language
                        {
                            element: "Field__enumeration.60744674d910fa1620a17eb7",
                            region: "middle"
                        },
                        // roles
                        {
                            element: "Field__multiple.607445fcb2cf1a15b3ca6daa",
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

    // Menu User Add
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.6135ff3b9dc06a7883f17fa6",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Users Add",
            name: "usersAdd",
            parents: ["Menu.611bbe7081f74a458fd2deaa"],
            hiddenInLeftSidebar: true,
            action: {
                link: "Form.6135e6083239bb6ee38142c8",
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

    // Menu User Edit
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.61360078a81b3f799724cbf1",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Users Edit",
            name: "usersEdit",
            parents: ["Menu.611bbe7081f74a458fd2deaa"],
            hiddenInLeftSidebar: true,
            action: {
                edit: "Form.6135e6083239bb6ee38142c8",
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