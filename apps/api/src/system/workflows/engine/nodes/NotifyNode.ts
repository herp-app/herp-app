import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import NotificationResolver from "../../../../resolvers/NotificationResolver.js";
import { resolveRecipientRole } from "./recipientRole.js";
import { field } from "./nodeFields.js";
import { optionalString, recipientHids, requiredString } from "./nodeInputs.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/**
 * Sends an in-app notification to a role through the NotificationResolver —
 * the provider layer allows self-targeted roles and requires the
 * Notification:create permission for any other role, so a workflow can only
 * notify foreign roles when its execution identity may.
 *
 * Inputs (expression-enabled): `recipientRole` (role hid), `message`,
 * optional `title`, `severity`, `icon`, `type`.
 */
export class NotifyNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.notify,
        group: "data",
        label: "Notify users",
        description: "Send an in-app notification to a role",
        icon: "notifications",
    };

    public override readonly summary = ["{inputs.title}"];

    public override readonly inputSchema = {
        recipients: field("recipients", "referenceMultiple", "Recipients", {
            references: [
                { type: "Content__system__roles" },
                { type: "Content__system__users" },
            ],
            description: "Roles and/or users — a user receives through their personal role",
        }),
        message: field("message", "string", "Message"),
        title: field("title", "string", "Title", { optional: true }),
        severity: field("severity", "enumeration", "Severity", {
            optional: true,
            items: { info: "Info", warning: "Warning", error: "Error" },
        }),
        icon: field("icon", "string", "Icon", { optional: true }),
        type: field("type", "string", "Type", { optional: true }),
    };

    public override readonly outputSchema = {
        notifications: field("notifications", "unknown", "Notification hids"),
    };

    public async execute({ inputs, user }: INodeExecuteArgs): Promise<INodeOutcome> {
        const recipients = recipientHids(inputs.recipients);
        if (recipients.length === 0) {
            throw new Error("Notify node requires at least one entry in its `recipients` input");
        }
        const notifications: string[] = [];
        for (const recipient of recipients) {
            // A USER hid (picked user, trigger.actor pill) resolves to that
            // user's personal role — otherwise the notification would target
            // a role that does not exist and silently reach nobody.
            const recipientRole = await resolveRecipientRole(recipient, "Notify node");
            const notification = await NotificationResolver.getInstance().createNotification({
                user,
                input: {
                    recipientRole,
                    message: requiredString("Notify node", inputs, "message"),
                    title: optionalString("Notify node", inputs, "title"),
                    severity: optionalString("Notify node", inputs, "severity"),
                    icon: optionalString("Notify node", inputs, "icon"),
                    type: optionalString("Notify node", inputs, "type"),
                },
            });
            notifications.push(String(notification._hid ?? ""));
        }
        return { outputs: { notifications } };
    }
}
