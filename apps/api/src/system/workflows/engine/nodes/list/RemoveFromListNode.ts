import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../../Workflow.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../../NodeType.js";
import { WorkflowNodeType } from "../../NodeType.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";
import { field } from "../nodeFields.js";
import {
    LIST_SUB_GROUP,
    countOutputField,
    indexInputField,
    itemsInputField,
    listInputField,
    listOutputField,
} from "./listFields.js";
import { choiceSetting, fromEnd, listIncludes, listInput, requiredListIndex, spreadItemsInput } from "./listValues.js";

/**
 * @file Node type `workflow/list/remove` ("Remove from list", palette sub-group Lists): removes
 * items from a list by value — every occurrence, with the equality of listValues.ts (a hid and the
 * record it names are the same item) — or the item at an index, a negative index counting from
 * the end. An index the list does not have removes nothing. The inputs are never changed; the
 * result is a new list.
 */

const NODE_LABEL = "Remove from list node";

const MODES = ["value", "index"] as const;

/** Removes items from a list and publishes the new list. */
export class RemoveFromListNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.listRemove,
        group: "data",
        subGroup: LIST_SUB_GROUP,
        label: "Remove from list",
        description: "Removes items from a list by value (every occurrence) or the item at an index",
        icon: "playlist_remove",
    };

    public override readonly summary = ["by {config.by}"];

    public override readonly initialConfig = { by: "value" };

    public override readonly configurationSchema = {
        by: field("by", "enumeration", "Remove by", {
            optional: true,
            items: { value: "Value", index: "Index" },
            description: "Value (default) removes every occurrence of the items; Index removes the item at the index",
        }),
    };

    public override readonly inputSchema = {
        list: listInputField("The list to remove from — a single value counts as a one-item list"),
        items: itemsInputField("For Value: the items to remove, one per row — a row holding a list removes that list's items"),
        index: indexInputField("For Index: the position of the item to remove, 0 = the first; a negative index counts "
            + "from the end (-1 = the last item)"),
    };

    public override readonly outputSchema = {
        list: listOutputField(),
        removed: field("removed", "number", "Removed", { description: "Number of items removed" }),
        count: countOutputField(),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        try {
            choiceSetting(NODE_LABEL, (node.config ?? {}) as Record<string, unknown>, "by", MODES, "value");
        } catch (error) {
            throw new Error(`Workflow "${workflow.name}": node "${node.id}": ${(error as Error).message}`);
        }
    }

    public async execute({ config, inputs, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        const by = choiceSetting(NODE_LABEL, config, "by", MODES, "value");
        const list = listInput(inputs.list);

        if (by === "index") {
            const index = requiredListIndex(NODE_LABEL, inputs.index, "to remove by index");
            const at = fromEnd(index, list.length);
            if (at < 0 || at >= list.length) {
                log("info", `No item at index ${index} (the list has ${list.length}) — nothing removed`);
                return { outputs: { list, removed: 0, count: list.length } };
            }
            const result = list.filter((_item, position) => position !== at);
            return { outputs: { list: result, removed: 1, count: result.length } };
        }

        const unwanted = spreadItemsInput(inputs.items);
        const result = list.filter((item) => !listIncludes(unwanted, item));
        return { outputs: { list: result, removed: list.length - result.length, count: result.length } };
    }
}
