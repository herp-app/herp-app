import type { IValues } from "../fields/BaseCollection.js";
import _ from "lodash";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";

/**
 * @file The entities the system provides in code (tenants, users, roles and the like) as a target
 * of additions. Such an entity has no file on an instance until something adds to it: an app that
 * docks a field into it, or a change in the designer. Its file then holds what was added, and it is
 * laid over the system's entity. A key the file names wins, and the fields of both add up. So the
 * system's own fields stay whatever the file lists, and a field a later version of the core adds
 * arrives on every instance.
 */

/** How an entity of the system is named: by its hid, or by its bundle and name. */
export type SystemEntityMatch = { hid: string } | { bundle: string; name: string };

/** The entity the system provides under a hid, or under a name in a bundle. A copy: the caller may change it. */
export function systemEntityOf(match: SystemEntityMatch): IValues | undefined {
    const found = SystemConfigurationService.getInstance().getConfigurationsByType("entity").find(({ configuration }) => (
        "hid" in match
            ? String(configuration._hid) === match.hid
            : String(configuration.bundle) === match.bundle && configuration.name === match.name
    ));
    return found ? _.cloneDeep(found.configuration) as IValues : undefined;
}

/**
 * The file an instance has of a system entity, laid over that entity: the entity as it is in use.
 *
 * @param system the entity the system provides (systemEntityOf)
 * @param file what the instance has on disk for it, if anything
 */
export function overSystemEntity(system: IValues, file: IValues | undefined): IValues {
    if (!file) {
        return _.cloneDeep(system);
    }
    const fieldsOf = (entity: IValues): Record<string, unknown> => (_.isPlainObject(entity.fields) ? entity.fields as Record<string, unknown> : {});
    return _.cloneDeep({ ...system, ...file, fields: { ...fieldsOf(system), ...fieldsOf(file) } }) as IValues;
}
