import SystemConfigurationService from "../configurations/SystemConfigurationService.js";



export default function userDevicesLoggedInSystemConfiguration() {
    
    const sysConf = SystemConfigurationService.getInstance();

    // Devices Logged in Fields

    // Device Name
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.65e97e08164523bbf7cb584e",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userDeviceName",
            fieldType: "string",
            label: "Device Name",
        },
        protectedFields: [],
    });

    // Token
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__password.65e97e16d245f2ef5096e5ce",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userDeviceRefreshToken",
            fieldType: "password",
            label: "Refresh Token",
            protected: true,
            // A digest of the refresh token; list reads would otherwise return it.
            sensitive: true,
        },
        protectedFields: [],
    });

    // Token expiration date
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__date.65e97e1c7a5a21af9ce4e6fb",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userDeviceTokenExpiration",
            fieldType: "date",
            label: "Token Expiration",
            protected: true,
        },
        protectedFields: [],
    });


    // User Devices Logged In Entity
    sysConf.setConfiguration({
        configuration: {
            _hid: "Entity.65e97e8c9afb3946c3b53368",
            type: "entity",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userDevicesLoggedIn",
            label: "User Devices Logged In",
            description: "A list of devices the user is authenticated.",
            disableTenantScope: true,
            fields: {
                device: sysConf.getHid("field", "system", "userDeviceName"),
                refreshToken: sysConf.getHid("field", "system", "userDeviceRefreshToken"),
                expires: sysConf.getHid("field", "system", "userDeviceTokenExpiration"),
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
            _hid: "View.65e97ffd78cbe13ac7bb55a3",
            type: "view",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "userDevicesList",
            label: "Logged In Devices",
            description: "List all devices you are logged in",
            entity: sysConf.getHid("entity", "system", "userDevicesLoggedIn"),
            actions: [],
            viewType: {
                table: {
                    columns: [
                        // device name
                        {
                            field: sysConf.getHid("field", "system", "userDeviceName"),
                            sortable: true,
                        },
                        // Created at
                        {
                            field: "Field__date.6075958f7f15687dd627c75e",
                            sortable: true,
                        },
                        // Created by
                        {
                            field: "Field__reference.6075957b7867c07d94d7c841",
                            sortable: true,
                        },
                    ],
                    rowActions: [
                        "Menu.65e9817cce348dbc8a05fdde",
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

    // Menu User Devices Logged In Table
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.65e980b1ecfdb40869cf582c",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Devices",
            name: "userDevicesLoggedInMenu",
            icon: "devices",
            parent: "Menu.6398278ede9e82464566f75f",
            action: {
                link: "View.65e97ffd78cbe13ac7bb55a3",
            },
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
            "link",
        ],
    });


    // Logout Device
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.65e9817cce348dbc8a05fdde",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Logout",
            name: "usersDeviceLogout",
            parent: "Menu.65e980b1ecfdb40869cf582c",
            hiddenInLeftSidebar: true,
            action: {
                delete: sysConf.getHid("entity", "system", "userDevicesLoggedIn"),
            },
            icon: "logout",
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
            "link",
        ],
    });

}