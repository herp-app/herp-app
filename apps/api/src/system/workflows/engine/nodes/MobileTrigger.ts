import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeTypeMeta } from "../NodeType.js";
import { WorkflowTriggerNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { validateKeyedTrigger } from "./configValidation.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/**
 * @file Trigger node type `workflow/trigger/mobile`: a card on the phone app's home screen. Its
 * config (key, card description, icon, color, group, weight) shapes and orders the card; firing it
 * seeds the job's `context.trigger` like a manual trigger (data, actor, tenant, source).
 */

/** System icon / color input widget instances (SystemConfigurationService):
 *  WorkflowResolver.getNodeTypes populates the hids to widget objects, whose
 *  widgetType resolves to the icon and color pickers on the web. */
const ICON_INPUT_WIDGET = "FieldWidget.67ce1a01b3f4e7a1c0d5e020";
const COLOR_INPUT_WIDGET = "FieldWidget.67ce1a01b3f4e7a1c0d5e040";

/**
 * Fired from a card on the phone client's home screen. The phone lists the
 * mobile triggers the user may execute (GET /api/workflows/mobile-triggers)
 * and starts one via POST /api/workflows/:id/trigger with source "mobile".
 * The card shows the node label (fallback: workflow label) and the
 * description/icon configured here (fallback: the workflow's). The request
 * payload becomes `context.trigger.data`.
 */
export class MobileTrigger extends WorkflowTriggerNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.triggerMobile,
        group: "trigger",
        label: "Mobile trigger",
        description: "Fires from a card on the phone app's home screen",
        icon: "smartphone",
    };

    public override readonly summary = ["key: {config.key}", "group: {config.group}", "weight: {config.weight}"];

    public override readonly configurationSchema = {
        key: field("key", "string", "Key", {
            optional: true,
            description: "Distinguishes several mobile triggers — the phone passes it as `trigger`",
        }),
        description: field("description", "string", "Card description", {
            optional: true,
            description: "Small text under the card title on the phone (empty = the workflow's description). "
                + "Not the node's Comment, which stays an internal note",
        }),
        icon: field("icon", "string", "Icon", {
            optional: true,
            description: "Card icon on the phone (empty = the workflow's icon)",
            defaultInputWidget: ICON_INPUT_WIDGET,
        }),
        color: field("color", "string", "Color", {
            optional: true,
            description: "Card color on the phone",
            defaultInputWidget: COLOR_INPUT_WIDGET,
        }),
        group: field("group", "string", "Group", {
            optional: true,
            description: "Groups cards on the phone's home screen (empty = ungrouped, listed first)",
        }),
        weight: field("weight", "number", "Weight", {
            optional: true,
            description: "Fixed order on the phone: lower weights first (empty = 0), equal weights by title. "
                + "A group is placed by its lowest card weight",
        }),
    };

    public override readonly outputSchema = {
        data: field("data", "unknown", "Payload", { description: "The request payload passed to the trigger" }),
        actor: field("actor", "string", "Actor"),
        tenant: field("tenant", "string", "Tenant", { optional: true }),
        source: field("source", "string", "Source", {
            description: "How the run was started: mobile (a card on the phone app)",
        }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        validateKeyedTrigger(workflow, node, "mobile trigger");
    }
}
