import type { IValues } from "../fields/BaseCollection.js";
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

    // Content-link display widget for the parent hid — renders it as a link
    // that opens the changed document (type derived from the hid prefix).
    // systemOnly widget type; not user-selectable but rendered when wired here.
    sysConf.setConfiguration({
        configuration: {
            _hid: "FieldWidget.6a0000000000000000000072",
            type: "fieldWidget",
            bundle: SYSTEM_BUNDLE,
            name: "versionParentContentLink",
            label: "Parent content link",
            forField: "Field__string.6a0000000000000000000001",
            widgetType: "FieldWidgetType.6a0000000000000000000070",
            configuration: {},
        },
        protectedFields: [
            "forField",
            "name",
            "widgetType",
        ],
    });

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
            defaultDisplayWidget: "FieldWidget.6a0000000000000000000072",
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

    // Two entity opt-outs, both disable flags: unset and false mean the ordinary
    // case, so the stored value, the code and the checkbox in the entity form all
    // agree without a default. Read by VersionService, registered on EntitySchema
    // next to disableTenantScope.

    // Skips the full snapshot; the light-history record is still written.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__boolean.6a0000000000000000000004",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "disableVersionSnapshot",
            fieldType: "boolean",
            label: "No version snapshots",
            description: "Changes to this entity are recorded without storing the full values.",
            optional: true,
        },
        protectedFields: [],
    });

    // Skips versioning entirely — for entities that ARE a record of something that
    // happened (a job, a log, a probe result). Versioning those writes a copy per
    // write, which for a job reporting progress is one per heartbeat.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__boolean.6a0000000000000000000005",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "disableVersion",
            fieldType: "boolean",
            label: "No version history",
            description: "Changes to this entity are not recorded at all.",
            optional: true,
        },
        protectedFields: [],
    });

    // Autosave squashing window in minutes (the unit the AssetType policy uses): consecutive
    // updates by the same user within the window replace the previous version instead of
    // appending. Unset means the system default (app.versions.squashWindowMinutes, 10); 0 never
    // squashes this entity's changes.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__number.6aa173f9c289c1d55584c986",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "versionSquashWindowMinutes",
            fieldType: "number",
            label: "Version squash window (minutes)",
            description: "Consecutive saves by the same user within this many minutes are kept as one version. Empty uses the system default, 0 keeps every save.",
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

    // Built-in "Latest changes" table view — a dashboard-ready snapshot of the
    // most recent content changes (action / changed document / actor / time),
    // sorted by createdAt, capped at 10. Filter, sorting and pagination are
    // disabled so it stays a fixed latest-N list; `defaultSort` / `defaultLimit`
    // then enforce the order/count.
    sysConf.setConfiguration({
        configuration: {
            _hid: "View.6a0000000000000000000061",
            type: "view",
            bundle: SYSTEM_BUNDLE,
            name: "latestChanges",
            label: "Latest changes",
            description: "The most recent content changes across the system.",
            entity: sysConf.getHid("entity", "system", "versions"),
            viewType: {
                table: {
                    columns: [
                        // createdBy first → avatar-only (FieldReferenceUser default).
                        { sortable: false, field: "Field__reference.6075957b7867c07d94d7c841" },
                        { sortable: false, field: sysConf.getHid("field", "system", "versionAction") },
                        { sortable: false, field: sysConf.getHid("field", "system", "versionParent") },
                        { sortable: false, field: "Field__date.6075958f7f15687dd627c75e", widget: "FieldWidget.6a0000000000000000000091" },
                    ],
                    settings: { disableFilter: true, disableSorting: true, disablePagination: true, disableBulkOperations: true, hideHeader: true },
                },
            },
            defaultSort: '{"createdAt":-1}',
            defaultLimit: 10,
        } as unknown as IValues,
        protectedFields: [
            "type",
            "bundle",
            "name",
        ],
    });
}
