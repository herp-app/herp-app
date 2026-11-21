import SystemConfigurationService from "../configurations/SystemConfigurationService.js";

/**
 * @file The system configurations of the api keys of users: the entity, its fields, the forms and
 * the views. Each placement of the forms carries its stable id.
 */



export default function userApiKeysSystemConfiguration() {
    
    const sysConf = SystemConfigurationService.getInstance();

    // Devices Logged in Fields

    // secret
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__serial.660d1a0fefbaa42b368316dc",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userApiKeysSecret",
            fieldType: "serial",
            label: "Secret",
            description: "Use this secret to sign a request with api key",
            // 32 characters from a cryptographic random source (herp-expressions `generate`). The
            // signature check needs the raw value, so it is stored as is; `sensitive` keeps every
            // read from handing it out, and the create response reveals it once to its owner.
            format: "{{generate(32;abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ123456789$%&/?!)}}",
            protected: true,
            sensitive: true,
        },
        protectedFields: [],
    });

    // cloudAccess: whether the key may be used through the herp Cloud tunnel, from the internet.
    // Off unless an administrator turns it on (guardedEntities: a privileged field), so the
    // operator decides which identities the internet may use, whatever secret has leaked; the
    // tunnel refuses every other key with `bearer-invalid`.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__boolean.6ad0ad011cfed2432dd07b04",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userApiKeysCloudAccess",
            fieldType: "boolean",
            label: "Cloud access",
            description: "Lets this key be used through herp Cloud, from the internet. Only an administrator can turn it on; keys of administrators and identity managers are refused there all the same.",
            defaultValue: false,
            optional: true,
        },
        protectedFields: [],
    });

    // User Devices Logged In Entity
    sysConf.setConfiguration({
        configuration: {
            _hid: "Entity.660d1a3ee2fea024cf17f468",
            type: "entity",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userApiKeys",
            label: "User API Keys",
            description: "A list of api keys to access the api of herp.",
            disableTenantScope: true,
            fields: {
                label: sysConf.getHid("field", "system", "label"),
                secret: sysConf.getHid("field", "system", "userApiKeysSecret"),
                cloudAccess: sysConf.getHid("field", "system", "userApiKeysCloudAccess"),
            },
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
        ]
    });
    

    // User Table View
    sysConf.setConfiguration({
        configuration: {
            _hid: "View.660d1a877c56865b35107d31",
            type: "view",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userApiKeysList",
            label: "API Keys",
            description: "List all available and valid API keys",
            entity: sysConf.getHid("entity", "system", "userApiKeys"),
            actions: ["Menu.660d1c69447730071b8f5fb1"],
            viewType: {
                table: {
                    columns: [
                        // device label
                        {
                            field: sysConf.getHid("field", "system", "label"),
                            sortable: true,
                        },
                        // Created by
                        {
                            field: "Field__reference.6075957b7867c07d94d7c841",
                            sortable: true,
                        },
                        // Cloud access: which keys the internet may use, at a glance
                        {
                            field: sysConf.getHid("field", "system", "userApiKeysCloudAccess"),
                            sortable: true,
                        },
                    ],
                    rowActions: [
                        "Menu.6ad0ad01fc85640e72d9de00",
                        "Menu.660d1b6dd69e500d7367a633",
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

    // Menu User API keys In Table
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.660d1b7da94b0da4be19d2d2",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "API Keys",
            name: "userApiKeysMenu",
            icon: "key",
            parent: "Menu.6398278ede9e82464566f75f",
            action: {
                link: "View.660d1a877c56865b35107d31",
            },
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
            "link",
        ],
    });

    // Menu user add api keys
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.660d1c69447730071b8f5fb1",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Add API Key",
            name: "userApiKeysAddMenu",
            icon: "add",
            parent: "Menu.660d1b7da94b0da4be19d2d2",
            hiddenInLeftSidebar: true,
            action: {
                link: "Form.660d1cbf3119c2661aa86056",
            },
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
            "link",
        ],
    });

    // Edit API Key: the label, and the cloud access an administrator grants
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.6ad0ad01fc85640e72d9de00",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Edit",
            name: "userApiKeysEdit",
            parent: "Menu.660d1b7da94b0da4be19d2d2",
            hiddenInLeftSidebar: true,
            action: {
                edit: "Form.6ad0ad0168f38d78e034a645",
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

    // Remove API Key
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.660d1b6dd69e500d7367a633",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Logout",
            name: "userApiKeysRemove",
            parent: "Menu.660d1b7da94b0da4be19d2d2",
            hiddenInLeftSidebar: true,
            action: {
                delete: sysConf.getHid("entity", "system", "userApiKeys"),
            },
            icon: "key-off",
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
            "link",
        ],
    });


    // Create API Key Form
    sysConf.setConfiguration({
        configuration: {
            _hid: "Form.660d1cbf3119c2661aa86056",
            type: "form",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userApiKeysFormAdd",
            label: "Create an API Key",
            entity: sysConf.getHid("entity", "system", "userApiKeys"),
            layouts: [
                {
                    layout: "Layout.70866b7a6a08f4edbfecbd62", // three column layout
                    slots: [
                        // label field
                        {
                            element: { field: { fieldReference: sysConf.getHid("field", "system", "label") } },
                            _hid: "Item.6aff14972ad42d1f7024d33d",
                            slotId: "middle"
                        },
                        // secret
                        {
                            element: { field: { fieldReference: sysConf.getHid("field", "system", "userApiKeysSecret") } },
                            _hid: "Item.6aff1497930af9a1f9da0335",
                            slotId: "middle"
                        },
                        // user field
                        {
                            element: { field: { fieldReference: "Field__reference.6075957b7867c07d94d7c841" } },
                            _hid: "Item.6aff1497146f95847f6fa074",
                            slotId: "middle"
                        }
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

    // Edit API Key Form. Cloud access is the administrator's to set: for the key's owner the
    // record's `_can.readOnlyFields` (guardedEntities) renders it read-only, and a save drops it.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Form.6ad0ad0168f38d78e034a645",
            type: "form",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userApiKeysFormEdit",
            label: "Edit an API Key",
            entity: sysConf.getHid("entity", "system", "userApiKeys"),
            layouts: [
                {
                    layout: "Layout.70866b7a6a08f4edbfecbd62", // three column layout
                    slots: [
                        // label field
                        {
                            element: { field: { fieldReference: sysConf.getHid("field", "system", "label") } },
                            _hid: "Item.6aff149875f02e31137877ee",
                            slotId: "middle"
                        },
                        // cloud access
                        {
                            element: { field: { fieldReference: sysConf.getHid("field", "system", "userApiKeysCloudAccess") } },
                            _hid: "Item.6aff14980c22e2ed76a3a952",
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

}