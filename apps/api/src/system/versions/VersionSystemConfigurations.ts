import SystemConfigurationService from "../configurations/SystemConfigurationService.js";

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/**
 * System configurations for the Versions module's light-history store.
 *
 * `system__versions` is a regular content entity (so it gets the standard
 * permission pipeline, tenant scoping and ContentService persistence for
 * free). One record per content change:
 *   - `parent`  — hid of the changed content (plain string; a polymorphic
 *                 reference would force enumerating every content type).
 *   - `action`  — create | update | delete.
 *   - `changes` — JSON-encoded IFieldChange[] (only populated for updates).
 *   - actor / timestamp reuse the auto-added `createdBy` / `createdAt`.
 *
 * Full snapshots (opt-out per entity) are a separate store on the versions
 * DB connection and are NOT part of this entity.
 */
export default function versionSystemConfiguration() {

    const sysConf = SystemConfigurationService.getInstance();

    // parent — hid of the changed content document
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a0000000000000000000001",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "versionParent",
            fieldType: "string",
            label: "Parent",
            description: "Hid of the content document this version belongs to.",
        },
        protectedFields: [],
    });

    // action — what kind of change this version records
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__enumeration.6a0000000000000000000002",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "versionAction",
            fieldType: "enumeration",
            label: "Action",
            description: "The kind of change this version records.",
            items: {
                create: "Created",
                update: "Updated",
                delete: "Deleted",
            },
        },
        protectedFields: [],
    });

    // changes — JSON-encoded IFieldChange[] (only set for updates)
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a0000000000000000000003",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "versionChanges",
            fieldType: "string",
            label: "Changes",
            description: "JSON-encoded field-level diff for an update.",
            optional: true,
        },
        protectedFields: [],
    });

    // Entity opt-out flag: when set to false on an entity definition, the
    // Versions module skips writing a full snapshot for that entity (the
    // light-history record is still written). Default (absent/true) = on.
    // Read by VersionService; registered on EntitySchema like tenantScoped.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__boolean.6a0000000000000000000004",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "versionSnapshot",
            fieldType: "boolean",
            label: "Store version snapshots",
            description: "Whether full snapshots are stored for this entity's changes.",
            optional: true,
        },
        protectedFields: [],
    });

    // Version entity (light history)
    sysConf.setConfiguration({
        configuration: {
            _hid: "Entity.6a0000000000000000000010",
            type: "entity",
            bundle: SYSTEM_BUNDLE,
            name: "versions",
            label: "Version",
            description: "Light-weight change history for content documents.",
            fields: {
                parent: sysConf.getHid("field", "system", "versionParent"),
                action: sysConf.getHid("field", "system", "versionAction"),
                changes: sysConf.getHid("field", "system", "versionChanges"),
            },
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
        ],
    });
}
