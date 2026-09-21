import SystemConfigurationService from "../../configurations/SystemConfigurationService.js";

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/**
 * System configurations for the workflow user-task module (Phase 4).
 *
 * `system__workflowTasks` is a regular content entity holding one record per
 * Ask-user-input node that suspended a job. Assignment is **per Role** (like
 * notifications): every user holding `assigneeRole` sees the task in their
 * inbox; whoever submits first completes it for the whole role.
 *
 * `formSchema` stores the field definitions of the fill-in form; a submission
 * is validated against them (WorkflowTaskService). `token` is the correlation
 * token the resume call must present — it is engine-internal and must never
 * reach inbox clients (WorkflowTaskResolver strips it before returning).
 */
export default function workflowTaskSystemConfiguration() {

    const sysConf = SystemConfigurationService.getInstance();

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a0000000000000000000060",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "workflowTaskTitle",
            fieldType: "string",
            label: "Title",
            description: "Inbox headline (expressions already resolved by the engine).",
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a0000000000000000000061",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "workflowTaskDescription",
            fieldType: "string",
            label: "Description",
            optional: true,
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            // keyValue (dumb object storage), NOT the generic `schema`
            // field: the value is either a plain field map or the designer's
            // IWorkflowUserForm blob — its validation is owned by
            // WorkflowUserFormSchema at the consumers (node fail-fast,
            // submission), never by generic field plumbing.
            _hid: "Field__keyValue.6a0000000000000000000062",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "workflowTaskFormSchema",
            fieldType: "keyValue",
            label: "Form schema",
            description: "Fill-in form definition (field map or IWorkflowUserForm blob); submissions validate through WorkflowUserFormSchema.",
            items: {
                type: "field", bundle: SYSTEM_BUNDLE, name: "items", fieldType: "unknown",
                label: "Value", optional: true,
            },
        },
        protectedFields: [],
    });

    // Assignment point: the role whose holders see (and may submit) the task.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__reference.6a0000000000000000000063",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "workflowTaskAssigneeRole",
            fieldType: "reference",
            label: "Assignee role",
            description: "Role whose users receive this task in their inbox.",
            reference: { type: "Content__system__roles" },
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__enumeration.6a0000000000000000000064",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "workflowTaskStatus",
            fieldType: "enumeration",
            label: "Status",
            items: {
                open: "Open",
                done: "Done",
                cancelled: "Cancelled",
            },
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a0000000000000000000065",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "workflowTaskJobId",
            fieldType: "string",
            label: "Job id",
            description: "The suspended workflow job this task wakes on submit.",
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a0000000000000000000066",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "workflowTaskNodeId",
            fieldType: "string",
            label: "Node id",
            description: "The Ask-user-input node that created this task.",
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__date.6a0000000000000000000068",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "workflowTaskDue",
            fieldType: "date",
            label: "Due",
            optional: true,
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__multiple.6a000000000000000000006b",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "workflowTaskButtons",
            fieldType: "multiple",
            label: "Buttons",
            description: "Ordered dialog buttons of the fill-in form (the node's effective list).",
            optional: true,
            items: {
                type: "field", bundle: SYSTEM_BUNDLE, name: "button", fieldType: "document",
                label: "Button",
                fields: {
                    key: { type: "field", bundle: SYSTEM_BUNDLE, name: "key", fieldType: "string", label: "Key" },
                    label: { type: "field", bundle: SYSTEM_BUNDLE, name: "label", fieldType: "string", label: "Label", optional: true },
                    submit: { type: "field", bundle: SYSTEM_BUNDLE, name: "submit", fieldType: "boolean", label: "Submits values", optional: true },
                    color: { type: "field", bundle: SYSTEM_BUNDLE, name: "color", fieldType: "string", label: "Color", optional: true },
                    icon: { type: "field", bundle: SYSTEM_BUNDLE, name: "icon", fieldType: "string", label: "Icon", optional: true },
                },
            },
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__enumeration.6aad8d00b22bd70e4171ae88",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "workflowTaskDialogSize",
            fieldType: "enumeration",
            label: "Dialog size",
            description: "How wide the fill-in dialog opens (the node's setting).",
            optional: true,
            items: {
                small: "Small",
                medium: "Medium",
                large: "Large",
                full: "Full width",
            },
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a000000000000000000006d",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "workflowTaskButton",
            fieldType: "string",
            label: "Pressed button",
            description: "Key of the button that completed the task.",
            optional: true,
        },
        protectedFields: [],
    });

    // keyValue for the same Mongoose-cast reason as `values` below.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__keyValue.6a000000000000000000006c",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "workflowTaskInitialValues",
            fieldType: "keyValue",
            label: "Initial values",
            description: "Prefill of the fill-in form (resolved against the job context).",
            optional: true,
            items: {
                // optional: prefills are best-effort — an entry must never
                // fail the task creation on a required check.
                type: "field", bundle: SYSTEM_BUNDLE, name: "items", fieldType: "unknown",
                label: "Value", optional: true,
            },
        },
        protectedFields: [],
    });

    // keyValue, not `unknown`: FieldUnknown persists with a Boolean storage
    // type, so an object submission would fail the Mongoose cast. keyValue
    // stores an arbitrary object map with per-entry unknown items.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__keyValue.6a0000000000000000000069",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "workflowTaskValues",
            fieldType: "keyValue",
            label: "Submitted values",
            optional: true,
            items: {
                type: "field", bundle: SYSTEM_BUNDLE, name: "items", fieldType: "unknown",
                label: "Value",
            },
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__reference.6a000000000000000000006a",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "workflowTaskSubmittedBy",
            fieldType: "reference",
            label: "Submitted by",
            optional: true,
            reference: { type: "Content__system__users" },
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Entity.6a0000000000000000000070",
            type: "entity",
            bundle: SYSTEM_BUNDLE,
            name: "workflowTasks",
            label: "Workflow task",
            description: "User tasks created by suspended Ask-user-input workflow nodes.",
            disableVersionSnapshot: true,
            // Assignment is per Role, not per tenant — mirrors notifications:
            // no create path carries a tenant, so an injected REQUIRED tenant
            // reference would fail every task create.
            disableTenantScope: true,
            fields: {
                title: sysConf.getHid("field", "system", "workflowTaskTitle"),
                description: sysConf.getHid("field", "system", "workflowTaskDescription"),
                formSchema: sysConf.getHid("field", "system", "workflowTaskFormSchema"),
                assigneeRole: sysConf.getHid("field", "system", "workflowTaskAssigneeRole"),
                status: sysConf.getHid("field", "system", "workflowTaskStatus"),
                jobId: sysConf.getHid("field", "system", "workflowTaskJobId"),
                nodeId: sysConf.getHid("field", "system", "workflowTaskNodeId"),
                due: sysConf.getHid("field", "system", "workflowTaskDue"),
                buttons: sysConf.getHid("field", "system", "workflowTaskButtons"),
                dialogSize: sysConf.getHid("field", "system", "workflowTaskDialogSize"),
                initialValues: sysConf.getHid("field", "system", "workflowTaskInitialValues"),
                values: sysConf.getHid("field", "system", "workflowTaskValues"),
                submittedBy: sysConf.getHid("field", "system", "workflowTaskSubmittedBy"),
                button: sysConf.getHid("field", "system", "workflowTaskButton"),
            },
        },
        protectedFields: [
            "type",
            "bundle",
            "name",
        ],
    });
}
