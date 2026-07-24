import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import type { IWorkflowNavigateSignal, WorkflowNavigateTarget } from "herp-types";
import { WorkflowNodeType } from "../NodeType.js";
import EventLogService from "../../../eventLogs/EventLogService.js";
import { field } from "./nodeFields.js";

const TARGETS: readonly WorkflowNavigateTarget[] = ["sameTab", "newTab", "newPane"];

/** Required string input: rejects absent values and non-primitives (a
 *  mis-typed expression must fail loudly, not leak "[object Object]"). */
function requiredString(inputs: Record<string, unknown>, key: string): string {
    const value = inputs[key];
    if (typeof value === "string" && value.length > 0) return value;
    if (typeof value === "number") return String(value);
    throw new Error(`Navigate node requires a string \`${key}\` input`);
}

function optionalString(inputs: Record<string, unknown>, key: string): string | undefined {
    const value = inputs[key];
    if (value === undefined || value === null || value === "") return undefined;
    if (typeof value === "string" || typeof value === "number") return String(value);
    throw new Error(`Navigate node input \`${key}\` must be a string`);
}

/**
 * Asks a user's online clients to navigate — to a configured menu, or (when
 * no menu is set) to the content's canonical route (default menu/display of
 * its entity, resolved client-side). Delivery is a fire-and-forget signal on
 * the generic `/events` stream: clients of the target user act on it, an
 * offline user never sees it — the node NEVER fails on delivery (a broadcast
 * has no delivery status) and completes immediately.
 */
export class NavigateUserNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/utility/navigate",
        group: "utility",
        label: "Navigate user",
        description: "Send the user's open clients to a menu or a content's default route",
        icon: "near_me",
    };

    public override readonly summary = ["{config.target}"];

    public override readonly configurationSchema = {
        menu: field("menu", "reference", "Menu", {
            optional: true,
            reference: { type: "Menu" },
            description: "Menu to open; empty = the content's default route (needs a contentId)",
        }),
        target: field("target", "enumeration", "Target", {
            items: { sameTab: "Same tab", newTab: "New tab", newPane: "New pane" },
            description: "Where the destination opens in the user's client",
        }),
        background: field("background", "boolean", "Open in background", {
            optional: true,
            description: "Do not bring the opened tab/pane to front (sameTab always focuses)",
        }),
    };

    public override readonly inputSchema = {
        user: field("user", "reference", "User", {
            reference: { type: "Content__system__users" },
            description: "Who navigates — e.g. the trigger actor or a task's submittedBy",
        }),
        contentId: field("contentId", "string", "Content id", {
            optional: true,
            description: "Record to open at the target (required without a menu)",
        }),
    };

    public async execute({ config, inputs, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        const user = requiredString(inputs, "user");
        const contentId = optionalString(inputs, "contentId");
        const menu = typeof config.menu === "string" && config.menu.length > 0 ? config.menu : undefined;
        if (!menu && !contentId) {
            throw new Error("Navigate node needs a menu or a contentId — with neither there is no destination");
        }
        const target = TARGETS.includes(config.target as WorkflowNavigateTarget)
            ? config.target as WorkflowNavigateTarget
            : "sameTab";

        const signal: IWorkflowNavigateSignal = {
            user,
            ...(menu ? { menu } : {}),
            ...(contentId ? { contentId } : {}),
            target,
            // Config is an opt-OUT flag (checkbox off = focus) so the first
            // click on it changes behavior; the wire signal stays `focus`.
            focus: config.background !== true,
        };
        // Hid-only broadcast (same convention as the task events); the target
        // user's clients self-select via the source.
        EventLogService.getInstance().emit({
            source: ["workflowNavigate", user],
            action: "navigate",
            name: "workflowNavigate:navigate",
            payload: { content: contentId ?? menu ?? "", data: signal },
        });
        log("info", `Navigation signal sent to user ${user} (${menu ? `menu ${menu}` : `content ${contentId}`}, ${target})`);
        return { outputs: {} };
    }
}
