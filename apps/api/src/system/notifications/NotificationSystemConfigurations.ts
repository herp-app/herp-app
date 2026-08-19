import SystemConfigurationService from "../configurations/SystemConfigurationService.js";

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/**
 * System configurations for the Notification module.
 *
 * `system__notifications` is a regular content entity. Delivery is **per Role**,
 * never per user: a notification is created once on a `recipientRole`; every user
 * holding that role sees the same record, and a dismiss (soft delete) clears it
 * for all of them. Each user owns a personal role (UserService.createUser,
 * `type:"user"`) so "notify a user" == "notify their personal role"; `@all`
 * creates one notification per personal role.
 *
 * Display fields mirror the frontend `INotification` (message/title/severity/
 * icon/removeAfter) so the existing bell can render persisted notifications.
 * `source` ({menu, contentId, elementId}) lets a notification deep-link anywhere
 * (and scroll to / flash an element, e.g. a comment).
 */
export default function notificationSystemConfiguration() {

    const sysConf = SystemConfigurationService.getInstance();

    // Delivery point: the role whose holders receive this notification.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__reference.6a0000000000000000000040",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "notificationRecipientRole",
            fieldType: "reference",
            label: "Recipient role",
            description: "Role whose users receive this notification (e.g. a user's personal role).",
            reference: { type: "Content__system__roles" },
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a0000000000000000000041",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "notificationType",
            fieldType: "string",
            label: "Type",
            description: "Notification kind, e.g. \"mention\".",
            optional: true,
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a0000000000000000000042",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "notificationTitle",
            fieldType: "string",
            label: "Title",
            optional: true,
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a0000000000000000000043",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "notificationMessage",
            fieldType: "string",
            label: "Message",
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a0000000000000000000044",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "notificationSeverity",
            fieldType: "string",
            label: "Severity",
            description: "success | warning | error | info.",
            optional: true,
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a0000000000000000000045",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "notificationIcon",
            fieldType: "string",
            label: "Icon",
            optional: true,
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a0000000000000000000046",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "notificationRemoveAfter",
            fieldType: "string",
            label: "Remove after",
            description: "Read behaviour: \"hovered\" | \"clicked\" | \"action\" | a number (ms).",
            optional: true,
        },
        protectedFields: [],
    });

    // Deep-link target: which menu to open, which content to scope to, and an
    // optional element (e.g. a comment hid) to scroll to / flash.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__document.6a0000000000000000000047",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "notificationSource",
            fieldType: "document",
            label: "Source",
            optional: true,
            fields: {
                menu: {
                    type: "field", bundle: SYSTEM_BUNDLE, name: "menu", fieldType: "reference",
                    label: "Menu", optional: true, reference: { type: "Menu" },
                },
                contentId: {
                    type: "field", bundle: SYSTEM_BUNDLE, name: "contentId", fieldType: "string",
                    label: "Content", optional: true,
                },
                elementId: {
                    type: "field", bundle: SYSTEM_BUNDLE, name: "elementId", fieldType: "string",
                    label: "Element", optional: true,
                },
            },
        },
        protectedFields: [],
    });

    // Users referenced by the triggering event (e.g. @-mentions).
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__multiple.6a0000000000000000000048",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "notificationMentions",
            fieldType: "multiple",
            label: "Mentions",
            optional: true,
            items: {
                type: "field", bundle: SYSTEM_BUNDLE, name: "items", fieldType: "reference",
                label: "User", reference: { type: "Content__system__users" },
            },
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__boolean.6a0000000000000000000049",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "notificationRead",
            fieldType: "boolean",
            label: "Read",
            optional: true,
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Entity.6a0000000000000000000050",
            type: "entity",
            bundle: SYSTEM_BUNDLE,
            name: "notifications",
            label: "Notification",
            description: "Per-role notifications surfaced in the notification bell.",
            disableVersionSnapshot: true,
            // Delivery is per Role, not per tenant — and no create path ever
            // passed a tenant, so the injected REQUIRED tenant reference made
            // every notification create fail validation.
            disableTenantScope: true,
            fields: {
                recipientRole: sysConf.getHid("field", "system", "notificationRecipientRole"),
                type: sysConf.getHid("field", "system", "notificationType"),
                title: sysConf.getHid("field", "system", "notificationTitle"),
                message: sysConf.getHid("field", "system", "notificationMessage"),
                severity: sysConf.getHid("field", "system", "notificationSeverity"),
                icon: sysConf.getHid("field", "system", "notificationIcon"),
                removeAfter: sysConf.getHid("field", "system", "notificationRemoveAfter"),
                source: sysConf.getHid("field", "system", "notificationSource"),
                mentions: sysConf.getHid("field", "system", "notificationMentions"),
                read: sysConf.getHid("field", "system", "notificationRead"),
            },
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
        ],
    });
}
