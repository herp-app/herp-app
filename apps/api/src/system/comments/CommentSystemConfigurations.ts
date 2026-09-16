import type { IValues } from "../fields/BaseCollection.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/**
 * System configurations for the Comment module — a built-in timeline source.
 *
 * `system__comments` is a regular content entity (standard permission
 * pipeline, tenant scoping, search-indexable like any content). One record
 * per comment:
 *   - `parent`   — hid of the commented content document (plain string, like
 *                  versions; avoids enumerating every content type).
 *   - `body`     — the comment text.
 *   - `mentions` — referenced users (@-mentions); drives notifications later.
 *   - author / timestamp reuse the auto `createdBy` / `createdAt`.
 *
 * Opted out of versioning entirely (disableVersion + disableVersionSnapshot):
 * a comment is a timeline entry itself, not versioned content. CommentService
 * emits content:* events for its writes (workflow triggers / websocket), so
 * without the opt-out every comment would also grow a version history.
 */
export default function commentSystemConfiguration() {

    const sysConf = SystemConfigurationService.getInstance();

    // Content-link display widget for the comment's parent hid — renders it as a
    // link that opens the commented document (where the comment lives in the
    // timeline). Reuses the systemOnly content-link widget type.
    sysConf.setConfiguration({
        configuration: {
            _hid: "FieldWidget.6a0000000000000000000073",
            type: "fieldWidget",
            bundle: SYSTEM_BUNDLE,
            name: "commentParentContentLink",
            label: "Parent content link",
            forField: "Field__string.6a0000000000000000000020",
            widgetType: "FieldWidgetType.6a0000000000000000000070",
            configuration: {},
        },
        protectedFields: [
            "forField",
            "name",
            "widgetType",
        ],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a0000000000000000000020",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "commentParent",
            fieldType: "string",
            label: "Parent",
            description: "Hid of the content document this comment belongs to.",
            defaultDisplayWidget: "FieldWidget.6a0000000000000000000073",
        },
        protectedFields: [],
    });

    // Markdown display widget for the comment body — renders markdown and
    // resolves `{{mention(...)}}` into pills, so the raw expression text doesn't
    // leak into tables/displays.
    sysConf.setConfiguration({
        configuration: {
            _hid: "FieldWidget.6a0000000000000000000071",
            type: "fieldWidget",
            bundle: SYSTEM_BUNDLE,
            name: "commentBodyMarkdownDisplay",
            label: "Comment body (markdown)",
            forField: "Field__string.6a0000000000000000000021",
            widgetType: "FieldWidgetType.61e53e157c62f97ffb5b2401",
            configuration: {},
        },
        protectedFields: [
            "forField",
            "name",
            "widgetType",
        ],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a0000000000000000000021",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "commentBody",
            fieldType: "string",
            label: "Comment",
            description: "The comment text.",
            defaultDisplayWidget: "FieldWidget.6a0000000000000000000071",
        },
        protectedFields: [],
    });

    // Multiple of references to users: a `multiple` field whose item is a
    // single `reference` to users (mirrors userRoles). `referenceMultiple`
    // would be wrong — that is one polymorphic reference across several types,
    // not many user references.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__multiple.6a0000000000000000000022",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "commentMentions",
            fieldType: "multiple",
            label: "Mentions",
            description: "Users mentioned in the comment.",
            optional: true,
            items: {
                type: "field",
                bundle: SYSTEM_BUNDLE,
                name: "items",
                fieldType: "reference",
                label: "User",
                reference: {
                    type: "Content__system__users",
                },
            },
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Entity.6a0000000000000000000030",
            type: "entity",
            bundle: SYSTEM_BUNDLE,
            name: "comments",
            label: "Comment",
            description: "User comments attached to content documents (timeline source).",
            disableVersion: true,
            disableVersionSnapshot: true,
            fields: {
                parent: sysConf.getHid("field", "system", "commentParent"),
                body: sysConf.getHid("field", "system", "commentBody"),
                mentions: sysConf.getHid("field", "system", "commentMentions"),
            },
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
        ],
    });

    // Relative-time display for the shared `createdAt` field — used by the
    // "latest …" views so the time column reads "5 minutes ago". Registered
    // once here; referenced by both the comment and version views.
    sysConf.setConfiguration({
        configuration: {
            _hid: "FieldWidget.6a0000000000000000000091",
            type: "fieldWidget",
            bundle: SYSTEM_BUNDLE,
            name: "createdAtRelativeDisplay",
            label: "Created at (relative)",
            forField: "Field__date.6075958f7f15687dd627c75e",
            widgetType: "FieldWidgetType.6a0000000000000000000090",
            configuration: { defaultMode: "relative" },
        },
        protectedFields: [
            "forField",
            "name",
            "widgetType",
        ],
    });

    // Built-in "Latest comments" table view — a dashboard-ready snapshot of the
    // most recent comments (body / author / time), sorted by createdAt, capped
    // at 10. Filter, sorting and pagination are disabled so it stays a fixed
    // latest-N list; `defaultSort` / `defaultLimit` then enforce the order/count.
    sysConf.setConfiguration({
        configuration: {
            _hid: "View.6a0000000000000000000060",
            type: "view",
            bundle: SYSTEM_BUNDLE,
            name: "latestComments",
            label: "Latest comments",
            description: "The most recent comments across the system.",
            entity: sysConf.getHid("entity", "system", "comments"),
            viewType: {
                table: {
                    columns: [
                        // createdBy first → avatar-only (FieldReferenceUser default).
                        { sortable: false, field: "Field__reference.6075957b7867c07d94d7c841" },
                        { sortable: false, field: sysConf.getHid("field", "system", "commentBody") },
                        { sortable: false, field: sysConf.getHid("field", "system", "commentParent") },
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
