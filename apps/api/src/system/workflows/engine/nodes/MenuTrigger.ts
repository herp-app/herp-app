import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeTypeMeta } from "../NodeType.js";
import { WorkflowTriggerNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { validateKeyedTrigger } from "./configValidation.js";
import { ICON_INPUT_WIDGET } from "./triggerInputWidgets.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/**
 * @file Trigger node type `workflow/trigger/menu`: a menu action button; seeds `context.trigger`
 * with actor, the open record, data, tenant and source, with an optional entity gate and a
 * once-per-record guard. A trigger with an entity gate is also listed as an action of the records
 * of that entity (the layout element `workflowActions`, GET /api/workflows/menu-triggers). There
 * its config (description, icon, group, weight) shapes and orders its button, as a mobile trigger's
 * does for its phone card.
 */

/**
 * Fired from a menu action button (views, displays, forms, markdown links).
 * The button pulls its payload from the surrounding data context: the acting
 * user becomes `actor`, the open record (when present) `contentId`. The
 * optional bundle/entity gate restricts WHERE the trigger accepts a content —
 * the button disables itself on mismatch and the server rejects it as well.
 */
export class MenuTrigger extends WorkflowTriggerNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.triggerMenu,
        group: "trigger",
        label: "Menu trigger",
        description: "Fires from a menu action button; carries the acting user and the open record",
        icon: "smart_button",
    };

    public override readonly summary = ["key: {config.key}", "{config.bundle}/{config.entity}", "group: {config.group}", "weight: {config.weight}"];

    public override readonly configurationSchema = {
        key: field("key", "string", "Key", {
            optional: true,
            description: "Distinguishes several menu triggers — selected by the menu action",
        }),
        bundle: field("bundle", "reference", "Bundle gate", {
            optional: true,
            reference: { type: "Bundle" },
            options: { valueKey: "name" },
            description: "Only accept records of this bundle (empty = any)",
        }),
        entity: field("entity", "reference", "Entity gate", {
            optional: true,
            reference: { type: "Entity" },
            options: { valueKey: "name" },
            description: "Only accept records of this entity (empty = any)",
        }),
        once: field("once", "boolean", "Once per record", {
            optional: true,
            description: "Fire at most once per record: an active or completed run blocks further "
                + "starts for the same content (failed/cancelled runs do not). Requires a record",
        }),
        description: field("description", "string", "Action description", {
            optional: true,
            description: "Tooltip of the button in a record's list of workflow actions (empty = the workflow's "
                + "description). Not the node's Comment, which stays an internal note",
        }),
        icon: field("icon", "string", "Icon", {
            optional: true,
            description: "Icon of the button in a record's list of workflow actions (empty = the workflow's icon)",
            defaultInputWidget: ICON_INPUT_WIDGET,
        }),
        group: field("group", "string", "Group", {
            optional: true,
            description: "Groups the buttons in a record's list of workflow actions (empty = ungrouped, listed first)",
        }),
        weight: field("weight", "number", "Weight", {
            optional: true,
            description: "Fixed order in a record's list of workflow actions: lower weights first (empty = 0), "
                + "equal weights by label. A group is placed by its lowest weight",
        }),
    };

    public override readonly outputSchema = {
        actor: field("actor", "string", "Actor", { description: "Hid of the user who pressed the button" }),
        contentId: field("contentId", "string", "Content id", {
            optional: true,
            description: "Hid of the record open where the button was pressed",
        }),
        data: field("data", "unknown", "Payload", { optional: true }),
        tenant: field("tenant", "string", "Tenant", { optional: true }),
        source: field("source", "string", "Source", {
            description: "How the run was started: menu (a menu action button)",
        }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        validateKeyedTrigger(workflow, node, "menu trigger");
    }
}
