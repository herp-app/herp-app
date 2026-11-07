import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../../NodeType.js";
import { WorkflowNodeType } from "../../NodeType.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";
import { LIST_SUB_GROUP, countOutputField, dropEmptyConfigField, itemsInputField, listOutputField } from "./listFields.js";
import { booleanSetting, isEmptyListItem, itemsInput } from "./listValues.js";

/**
 * @file Node type `workflow/list/new` ("New list", palette sub-group Lists): builds a list from
 * values and pills, one item per row. Empty items (e.g. a Find node that found nothing) are left
 * out unless switched off; an item that is itself a list stays ONE item — it is not flattened (Add
 * to list adds the items of a list one by one).
 */

const NODE_LABEL = "New list node";

/** Builds a list from its items — the start of a list later nodes add to or remove from. */
export class NewListNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.listNew,
        group: "data",
        subGroup: LIST_SUB_GROUP,
        label: "New list",
        description: "Builds a list from values and pills; an item that is itself a list stays one item",
        icon: "list",
    };

    public override readonly initialConfig = { dropEmpty: true };

    public override readonly configurationSchema = {
        dropEmpty: dropEmptyConfigField(),
    };

    public override readonly inputSchema = {
        items: itemsInputField("The list's items, one per row — a value or a pill; a pill to a list adds that list as "
            + "one item (no flattening)"),
    };

    public override readonly outputSchema = {
        list: listOutputField(),
        count: countOutputField(),
    };

    public async execute({ config, inputs }: INodeExecuteArgs): Promise<INodeOutcome> {
        const dropEmpty = booleanSetting(NODE_LABEL, config, "dropEmpty", true);
        const items = itemsInput(inputs.items);
        const list = dropEmpty ? items.filter((item) => !isEmptyListItem(item)) : items;
        return { outputs: { list, count: list.length } };
    }
}
