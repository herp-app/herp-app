import SystemConfigurationService from "../configurations/SystemConfigurationService.js";

/**
 * @file The system configurations of users and roles: the user entity and its fields (the user
 * type among them: human, app, technical), forms, views and menus.
 */



export default function userSystemConfiguration() {

    const sysConf = SystemConfigurationService.getInstance();

    // ── User entity & field definitions (moved from User.ts to avoid top-level side effects) ──

    // RealName
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.613731682a4f572e33758d22",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userRealName",
            fieldType: "string",
            label: "Name",
        },
        protectedFields: [],
    });

    // Username
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.61372d863a3ab42bcec801a5",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "username",
            fieldType: "string",
            label: "Username",
        },
        protectedFields: [],
    });

    // E-Mail
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.607440215a461512f98b1a3c",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userEmail",
            fieldType: "string",
            label: "E-Mail",
        },
        protectedFields: [],
    });

    // Password
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__password.60744519c1ee1614c73199e6",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userPassword",
            fieldType: "password",
            label: "Password",
            // The bcrypt hash: no read, list, event or version diff hands it out.
            sensitive: true,
        },
        protectedFields: [],
    });

    // Roles
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__multiple.607445fcb2cf1a15b3ca6daa",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userRoles",
            fieldType: "multiple",
            label: "Roles",
            description: "Roles the user related to",
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: "items",
                fieldType: "reference",
                label: "Role",
                description: "Role the user related to",
                reference: {
                    type: "Content__system__roles"
                }
            },
        },
        protectedFields: [],
    });

    // Language
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__enumeration.60744674d910fa1620a17eb7",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userLanguage",
            fieldType: "enumeration",
            label: "Language",
            defaultValue: "en",
            description: "The language of the user interface",
            items: {
                en: "English",
                de: "German",
            }
        },
        protectedFields: [],
    });

    // Avatar — reference into the Asset module, typed by the system Image
    // AssetType. Replaces the legacy base64 string (cleared by data migration
    // 0003; the document key stays `avatar`, users must re-upload).
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__asset.627a11e389e02ee60d83c5ef",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userAvatar",
            fieldType: "asset",
            label: "Avatar",
            optional: true,
            assetType: "AssetType.6b0000000000000000000120",
        },
        protectedFields: [],
    });

    // UserType Item (enumeration of categories)
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__enumeration.69efd80100000000000000a1",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userTypeItem",
            fieldType: "enumeration",
            label: "User Type",
            items: {
                human: "Human",
                app: "App",
                // A user for a machine, e.g. the api key holder of a shop server: gets user tokens
                // like a person, but is not counted as a billable user.
                technical: "Technical",
            },
        },
        protectedFields: [],
    });

    // UserType Multiple (collection of categories assigned to a user)
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__multiple.69efd80100000000000000a2",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userType",
            fieldType: "multiple",
            label: "User Type",
            description: "Categorizes the user (Human, App, ...).",
            optional: true,
            defaultValue: ["human"],
            items: sysConf.getHid("field", "system", "userTypeItem") as any,
            defaultInputWidget: "FieldWidget.69efd80100000000000000a3",
            defaultDisplayWidget: "FieldWidget.69efd80100000000000000a4",
        },
        protectedFields: [],
    });

    // UserType Input Widget (Tag-style)
    sysConf.setConfiguration({
        configuration: {
            _hid: "FieldWidget.69efd80100000000000000a3",
            type: "fieldWidget",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userTypeInput",
            label: "User Type Tags Input",
            forField: "Field__multiple.69efd80100000000000000a2",
            widgetType: "FieldWidgetType.61ee701cab7c017edfedf4b3",
            configuration: {
                _hid: "FieldWidgetConfiguration.69efd80100000000000000b1",
                colors: {
                    human: "#2E8BC4",
                    app: "#C46A2E",
                },
            },
        },
        protectedFields: [],
    });

    // UserType Display Widget (Tag-style)
    sysConf.setConfiguration({
        configuration: {
            _hid: "FieldWidget.69efd80100000000000000a4",
            type: "fieldWidget",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userTypeDisplay",
            label: "User Type Tags Display",
            forField: "Field__multiple.69efd80100000000000000a2",
            widgetType: "FieldWidgetType.61ee70a5399d147f6693b1ab",
            configuration: {
                _hid: "FieldWidgetConfiguration.69efd80100000000000000b2",
                displayLabel: "disable",
                colors: {
                    human: "#2E8BC4",
                    app: "#C46A2E",
                },
            },
        },
        protectedFields: [],
    });

    // User Entity
    sysConf.setConfiguration({
        configuration: {
            _hid: "Entity.60225caf44a0b4492923d4f3",
            type: "entity",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "users",
            label: "User",
            description: "Roles to manage access rights.",
            disableTenantScope: true,
            fields: {
                realName: sysConf.getHid("field", "system", "userRealName"),
                username: sysConf.getHid("field", "system", "username"),
                email: sysConf.getHid("field", "system", "userEmail"),
                password: sysConf.getHid("field", "system", "userPassword"),
                roles: sysConf.getHid("field", "system", "userRoles"),
                language: sysConf.getHid("field", "system", "userLanguage"),
                avatar: sysConf.getHid("field", "system", "userAvatar"),
                userType: sysConf.getHid("field", "system", "userType"),
            },
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
        ]
    });

    // ── End user entity & field definitions ──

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
                        // userType
                        {
                            field: "Field__multiple.69efd80100000000000000a2",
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
                        "Menu.69efd80100000000000000c1",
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
            parent: "Menu.611b822edddd2e37591acf25",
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
            parent: "Menu.6398278ede9e82464566f75f",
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
                    layout: "Layout.70866b7a6a08f4edbfecbd62", // three column layout
                    slots: [
                        // avatar field
                        {
                            element: { field: { fieldReference: "Field__asset.627a11e389e02ee60d83c5ef" } },
                            slotId: "middle"
                        },
                        // real name field
                        {
                            element: { field: { fieldReference: "Field__string.613731682a4f572e33758d22" } },
                            slotId: "middle"
                        },
                        // username field
                        {
                            element: { field: { fieldReference: "Field__string.61372d863a3ab42bcec801a5" } },
                            slotId: "middle"
                        },
                        // email field
                        {
                            element: { field: { fieldReference: "Field__string.607440215a461512f98b1a3c" } },
                            slotId: "middle"
                        },
                        // email password
                        {
                            element: { field: { fieldReference: "Field__password.60744519c1ee1614c73199e6" } },
                            slotId: "middle"
                        },
                        // language
                        {
                            element: { field: { fieldReference: "Field__enumeration.60744674d910fa1620a17eb7" } },
                            slotId: "middle"
                        },
                        // userType
                        {
                            element: { field: { fieldReference: "Field__multiple.69efd80100000000000000a2" } },
                            slotId: "middle"
                        },
                        // roles
                        {
                            element: { field: { fieldReference: "Field__multiple.607445fcb2cf1a15b3ca6daa" } },
                            slotId: "middle"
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

    // Profile Form: the self-service subset of the user form. A user edits their own name,
    // password, language and avatar here and sees their username and email, which only the
    // privileged change: the record's `_can.readOnlyFields` (guardedEntities) renders them
    // read-only for everyone else. User type and roles stay on the admin user form above.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Form.6acdd5204fe4aa0578ddd6aa",
            type: "form",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userProfileForm",
            label: "Profile",
            entity: "Entity.60225caf44a0b4492923d4f3",
            layouts: [
                {
                    layout: "Layout.70866b7a6a08f4edbfecbd62", // three column layout
                    slots: [
                        // avatar field
                        {
                            element: { field: { fieldReference: "Field__asset.627a11e389e02ee60d83c5ef" } },
                            slotId: "middle"
                        },
                        // real name field
                        {
                            element: { field: { fieldReference: "Field__string.613731682a4f572e33758d22" } },
                            slotId: "middle"
                        },
                        // username field
                        {
                            element: { field: { fieldReference: "Field__string.61372d863a3ab42bcec801a5" } },
                            slotId: "middle"
                        },
                        // email field
                        {
                            element: { field: { fieldReference: "Field__string.607440215a461512f98b1a3c" } },
                            slotId: "middle"
                        },
                        // password field
                        {
                            element: { field: { fieldReference: "Field__password.60744519c1ee1614c73199e6" } },
                            slotId: "middle"
                        },
                        // language
                        {
                            element: { field: { fieldReference: "Field__enumeration.60744674d910fa1620a17eb7" } },
                            slotId: "middle"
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
            parent: "Menu.611bbe7081f74a458fd2deaa",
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
            parent: "Menu.611bbe7081f74a458fd2deaa",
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

    // Menu User Delete (soft-delete via row action)
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.69efd80100000000000000c1",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Delete",
            name: "usersDelete",
            parent: "Menu.611bbe7081f74a458fd2deaa",
            hiddenInLeftSidebar: true,
            action: {
                delete: "Entity.60225caf44a0b4492923d4f3",
            },
            icon: "delete",
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
            "link",
        ],
    });

}