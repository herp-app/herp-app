import SystemConfigurationService from "../configurations/SystemConfigurationService.js";

export enum SystemMenusHid {
    Admin = "Persona.6391eb3bca5c6aff4902e155",
    Default = "Persona.6391ea3b2c579172bc2cc640",
}

export default function personaSystemConfiguration() {
    const sysConf = SystemConfigurationService.getInstance();

    // Default persona
    sysConf.setConfiguration({
        configuration: {
            _hid: SystemMenusHid.Default,
            type: "persona",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "default",
            label: "Standard Persona",
            icon: "home",
            color: "primary",
            primaryMenu: "Menu.6058c25d2b7824c9382005c7"
        },
        protectedFields: [
            "name",
            "type",
            "bundle",
            "_hid",
            "primaryMenu",
        ],
    });

    // Admin persona
    sysConf.setConfiguration({
        configuration: {
            _hid: SystemMenusHid.Admin,
            type: "persona",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "administration",
            label: "Administration",
            icon: "admin_panel_settings",
            color: "deepOrange",
            primaryMenu: "Menu.611b822edddd2e37591acf25",
            // Listed after an installation's own personas by default. Not
            // protected: reordering in the menu designer writes real weights
            // (0…n) for every persona, and those win.
            weight: 1000,
        },
        protectedFields: [
            "name",
            "type",
            "bundle",
            "_hid",
            "primaryMenu",
        ],
    });

}