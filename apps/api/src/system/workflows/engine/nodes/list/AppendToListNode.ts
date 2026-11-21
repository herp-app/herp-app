import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../../Workflow.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../../NodeType.js";
import { WorkflowNodeType } from "../../NodeType.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";
import { field } from "../nodeFields.js";
import {
    LIST_SUB_GROUP,
    countOutputField,
    dropEmptyConfigField,
    indexInputField,
    itemsInputField,
    listInputField,
    listOutputField,
} from "./listFields.js";
import {
    booleanSetting,
    choiceSetting,
    fromEnd,
    isEmptyListItem,
    spreadItemsInput,
    listIncludes,
    listInput,
    newListItems,
    requiredListIndex,
} from "./listValues.js";

/**
 * @file Node type `workflow/list/append` ("Add to list", palette sub-group Lists): adds items to a
 * list at the end, at the start or at an index — or replaces the item at an index (set at). With
 * "Without duplicates" it merges: items already in the list, and repeats among the new ones, are
 * skipped (equality: listValues.ts — a hid and the record it names are the same item). Empty new
 * items are left out unless switched off. The inputs are never changed; the result is a new list.
 */

const NODE_LABEL = "Add to list node";

const POSITIONS = ["end", "start", "index"] as const;
type Position = typeof POSITIONS[number];

const MODES = ["insert", "replace"] as const;
type Mode = typeof MODES[number];

interface IAppendSettings {
    position: Position;
    mode: Mode;
    unique: boolean;
    dropEmpty: boolean;
}

/** The node's settings; throws a readable problem (without workflow context) for invalid ones. */
function appendSettings(config: Record<string, unknown>): IAppendSettings {
    const position = choiceSetting(NODE_LABEL, config, "position", POSITIONS, "end");
    const mode = choiceSetting(NODE_LABEL, config, "mode", MODES, "insert");
    if (mode === "replace" && position !== "index") {
        throw new Error(`${NODE_LABEL} replaces only at an index — set the position to "At index"`);
    }
    return {
        position,
        mode,
        unique: booleanSetting(NODE_LABEL, config, "unique", false),
        dropEmpty: booleanSetting(NODE_LABEL, config, "dropEmpty", true),
    };
}

/** Adds items to a list, or replaces the item at an index, and publishes the new list. */
export class AppendToListNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.listAppend,
        group: "data",
        subGroup: LIST_SUB_GROUP,
        label: "Add to list",
        description: "Adds items to a list at the end, the start or an index, or replaces the item at an index — "
            + "optionally without duplicates",
        icon: "playlist_add",
    };

    public override readonly summary = ["{config.mode} at {config.position}"];

    public override readonly initialConfig = { position: "end", mode: "insert", unique: false, dropEmpty: true };

    public override readonly configurationSchema = {
        position: field("position", "enumeration", "Position", {
            optional: true,
            items: { end: "At the end", start: "At the start", index: "At index" },
            description: "Where the items go (default: at the end); At index takes the index input",
        }),
        mode: field("mode", "enumeration", "Mode", {
            optional: true,
            items: { insert: "Insert", replace: "Replace the item at the index" },
            description: "Insert (default) adds the items; Replace puts the first item in place of the item at the index "
                + "(only with At index)",
        }),
        unique: field("unique", "boolean", "Without duplicates", {
            optional: true,
            description: "On: items already in the list, and repeats among the new items, are skipped — merge without "
                + "duplicates; a hid and the record it names count as the same item",
        }),
        dropEmpty: dropEmptyConfigField(),
    };

    public override readonly inputSchema = {
        list: listInputField("The list to add to — empty starts a new list, a single value counts as a one-item list"),
        items: itemsInputField("The items to add, one per row — a row holding a list (a pill to a list) adds that "
            + "list's items one by one"),
        index: indexInputField("For At index: the position the items take, 0 = the first; a negative index counts "
            + "from the end (-1 = the last item); an insert beyond the ends goes to the start or the end"),
    };

    public override readonly outputSchema = {
        list: listOutputField(),
        added: field("added", "number", "Added", { description: "Number of items added or replaced" }),
        count: countOutputField(),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        try {
            appendSettings((node.config ?? {}) as Record<string, unknown>);
        } catch (error) {
            throw new Error(`Workflow "${workflow.name}": node "${node.id}": ${(error as Error).message}`);
        }
    }

    public async execute({ config, inputs, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        const settings = appendSettings(config);
        const list = listInput(inputs.list);
        const given = spreadItemsInput(inputs.items);
        const items = settings.dropEmpty ? given.filter((item) => !isEmptyListItem(item)) : given;

        if (settings.mode === "replace") {
            return { outputs: replaceAt(list, items, inputs.index, settings.unique, log) };
        }

        const added = settings.unique ? newListItems(list, items) : items;
        if (added.length < items.length) {
            log("info", `${items.length - added.length} item(s) already in the list skipped`);
        }
        let result: unknown[];
        if (settings.position === "start") {
            result = [...added, ...list];
        } else if (settings.position === "index") {
            const index = requiredListIndex(NODE_LABEL, inputs.index, "for the position \"At index\"");
            // A negative index counts from the end as the position the items take: -1 puts them last.
            const position = index < 0 ? list.length + 1 + index : index;
            const at = Math.min(Math.max(position, 0), list.length);
            result = [...list.slice(0, at), ...added, ...list.slice(at)];
        } else {
            result = [...list, ...added];
        }
        return { outputs: { list: result, added: added.length, count: result.length } };
    }
}

/** Set at: the item at `rawIndex` becomes the first new item. No new item = nothing to replace;
 *  an index the list does not have fails — the item would be lost otherwise. */
function replaceAt(
    list: unknown[],
    items: unknown[],
    rawIndex: unknown,
    unique: boolean,
    log: INodeExecuteArgs["log"],
): Record<string, unknown> {
    if (items.length === 0) {
        return { list, added: 0, count: list.length };
    }
    const index = requiredListIndex(NODE_LABEL, rawIndex, "to replace an item");
    const at = fromEnd(index, list.length);
    if (at < 0 || at >= list.length) {
        throw new Error(`${NODE_LABEL} cannot replace the item at index ${index}: the list has ${list.length} item(s)`);
    }
    if (items.length > 1) {
        log("warning", `Replace takes one item — ${items.length - 1} further item(s) ignored`);
    }
    const [item] = items;
    if (unique && listIncludes(list.filter((_entry, position) => position !== at), item)) {
        log("info", "The replacing item is already in the list — skipped");
        return { list, added: 0, count: list.length };
    }
    const result = [...list];
    result[at] = item;
    return { list: result, added: 1, count: result.length };
}
