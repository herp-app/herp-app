import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import type { IWorkflowNavigateSignal, IWorkflowNode, WorkflowNavigateTarget } from "herp-types";
import type Workflow from "../../Workflow.js";
import { WorkflowNodeType } from "../NodeType.js";
import EventLogService from "../../../eventLogs/EventLogService.js";
import MenuService from "../../../menu/MenuService.js";
import { field } from "./nodeFields.js";
import { optionalString, requiredString } from "./nodeInputs.js";
import { checkableName } from "./configValidation.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

const TARGETS: readonly WorkflowNavigateTarget[] = ["sameTab", "newTab", "newPane"];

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
        id: WORKFLOW_NODE_TYPES.navigate,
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

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        // Statically bound menu references must exist.
        const menu = (node.config as { menu?: unknown } | undefined)?.menu;
        if (!checkableName(menu)) { return; }
        if (!MenuService.getInstance().getMenuById(menu)) {
            throw new Error(`Workflow "${workflow.name}": node "${node.id}" references the unknown menu "${menu}"`);
        }
    }

    public async execute({ config, inputs, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        const user = requiredString("Navigate node", inputs, "user");
        const contentId = optionalString("Navigate node", inputs, "contentId");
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
