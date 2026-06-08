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
 * Opted out of full version snapshots (versionSnapshot:false): a comment is a
 * timeline entry itself, not versioned content.
 */
export default function commentSystemConfiguration() {

    const sysConf = SystemConfigurationService.getInstance();

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a0000000000000000000020",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "commentParent",
            fieldType: "string",
            label: "Parent",
            description: "Hid of the content document this comment belongs to.",
        },
        protectedFields: [],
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
            versionSnapshot: false,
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
}
