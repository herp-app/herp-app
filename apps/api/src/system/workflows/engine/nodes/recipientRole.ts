import UserService from "../../../user/UserService.js";
import { contentTypeOf, isHidOfType } from "herp-types";

/**
 * @file Turns the recipient of a task or a notification into a role. A user hid becomes the
 * personal role of that user.
 */

/**
 * The role a task/notification target resolves to. Role hids pass through;
 * a USER hid (e.g. `{{context(trigger:actor)}}` or a currentUser pill)
 * resolves to that user's PERSONAL role — the role titled like the username
 * (same convention as NotificationResolver.notifyUser), so "target the
 * triggering user" works without knowing about roles. Shared by every node
 * that addresses recipients (askUser assignee, Notify recipient).
 */
export async function resolveRecipientRole(raw: string, nodeLabel: string): Promise<string> {
    if (!isHidOfType(raw, contentTypeOf("system", "users"))) { return raw; }
    const user = await UserService.getInstance().getUserById(raw);
    if (!user) {
        throw new Error(`${nodeLabel}: recipient user ${raw} not found`);
    }
    const username = String((user.values as { username?: unknown }).username ?? "");
    const roles = await user.getRoles();
    const personal = roles.find((role) => role.title === username);
    if (!personal) {
        throw new Error(`${nodeLabel}: user ${raw} has no personal role (a role titled "${username}") to address`);
    }
    return personal._hid.toString();
}
