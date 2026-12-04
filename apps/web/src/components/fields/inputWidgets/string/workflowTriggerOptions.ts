import type { IWorkflow } from "herp-types";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/**
 * @file What the workflow trigger selector offers: the triggers of a workflow that an outside start
 * can name. These are the trigger nodes of one source (manual, menu or mobile) with a key. The key
 * is read as the core reads it: the text in the node's `config.key`, trimmed, and none when empty.
 */

/** One trigger of the workflow as the selector offers it. */
export interface ITriggerOption {
    key: string;
    label: string;
}

/** The node type of the trigger each source starts. */
const NODE_TYPE_OF_SOURCE: Readonly<Record<string, string>> = {
    manual: WORKFLOW_NODE_TYPES.triggerManual,
    menu: WORKFLOW_NODE_TYPES.triggerMenu,
    mobile: WORKFLOW_NODE_TYPES.triggerMobile,
};

/**
 * The keyed triggers of a source in a workflow, each key once (the first node wins), labelled with
 * the node's label or its key. Nothing without a workflow or for a source that has no trigger type.
 */
export function triggerOptionsOf(workflow: IWorkflow | undefined, source: string): ITriggerOption[] {
    const nodeType = Object.hasOwn(NODE_TYPE_OF_SOURCE, source) ? NODE_TYPE_OF_SOURCE[source] : undefined;
    if (!nodeType || !Array.isArray(workflow?.nodes)) return [];
    const options: ITriggerOption[] = [];
    for (const node of workflow.nodes) {
        if (node.nodeType !== nodeType) continue;
        const raw = node.config?.key;
        const key = typeof raw === "string" ? raw.trim() : "";
        if (key === "" || options.some((option) => option.key === key)) continue;
        options.push({ key, label: node.label || key });
    }
    return options;
}
