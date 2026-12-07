import { HOME_MENU_HID, SETUP_MENU_HID, SETUP_PERSONA_HID } from "herp-types";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";

/**
 * @file The personas the core ships in code (standard, setup and administration), each with its
 * label, icon, colour (a herp-ui colour or a semantic name) and primary menu. The standard
 * persona sits on the Home menu (`HOME_MENU_HID`).
 */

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
            primaryMenu: HOME_MENU_HID
        },
        protectedFields: [
            "name",
            "type",
            "bundle",
            "_hid",
            "primaryMenu",
        ],
    });

    /**
     * Setup persona — what ADMINS set up, as opposed to running the installation: document
     * templates, the stationery they print on, carriers, AI tasks. It exists so apps have one
     * place to dock their configuration areas, and so the Administration menu does not grow one
     * entry per installed app.
     */
    sysConf.setConfiguration({
        configuration: {
            _hid: SETUP_PERSONA_HID,
            type: "persona",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "setup",
            label: "Setup",
            icon: "tune",
            color: "info",
            primaryMenu: SETUP_MENU_HID,
            // Between an installation's own personas and Administration.
            weight: 900,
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
            color: "red",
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