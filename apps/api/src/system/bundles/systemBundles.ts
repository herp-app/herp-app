import SystemConfigurationService from "../configurations/SystemConfigurationService.js";

/**
 * @file The bundles the system provides in code, first of all the bundle "system". Such a bundle has
 * no bundle yml on an instance, so the writers and the delivery of an app, which find a bundle by
 * its yml, ask here for one they do not find: by its name for its hid, by its hid for its name.
 */

/** A bundle of the system: what a writer needs to file a document under it. */
export interface ISystemBundle {
    hid: string;
    name: string;
}

/** The bundle the system provides under a hid or a name. None when the system provides no such bundle. */
export function systemBundleOf(match: { hid: string } | { name: string }): ISystemBundle | undefined {
    const found = SystemConfigurationService.getInstance().getConfigurationsByType("bundle").find(({ configuration }) => (
        "hid" in match ? String(configuration._hid) === match.hid : configuration.name === match.name
    ));
    return found ? { hid: String(found.configuration._hid), name: String(found.configuration.name) } : undefined;
}
