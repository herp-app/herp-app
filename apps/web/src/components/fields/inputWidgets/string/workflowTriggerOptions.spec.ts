import { describe, expect, it } from "vitest";
import type { IWorkflow } from "herp-types";
import { WORKFLOW_NODE_TYPES } from "herp-types";
import { triggerOptionsOf } from "./workflowTriggerOptions";

/**
 * @file Which triggers of a workflow the trigger selector offers: the nodes of the asked source
 * (manual, menu or mobile) that carry a key, each key once, labelled with the node's label or the
 * key. A trigger without a key is not offered, since nothing could be stored for it.
 */

function workflowWith(nodes: IWorkflow["nodes"]): IWorkflow {
    return { _hid: "Workflow.6b08000000000000000000a1", type: "workflow", bundle: "Bundle.6b08000000000000000000a2", name: "w", label: "W", nodes } as IWorkflow;
}

const WORKFLOW = workflowWith([
    { id: "a", nodeType: WORKFLOW_NODE_TYPES.triggerManual, label: "Start by hand", config: { key: " start " } },
    { id: "b", nodeType: WORKFLOW_NODE_TYPES.triggerManual, config: { key: "retry" } },
    { id: "c", nodeType: WORKFLOW_NODE_TYPES.triggerManual, label: "No key" },
    { id: "d", nodeType: WORKFLOW_NODE_TYPES.triggerManual, label: "Blank key", config: { key: "  " } },
    { id: "e", nodeType: WORKFLOW_NODE_TYPES.triggerManual, label: "Second start", config: { key: "start" } },
    { id: "f", nodeType: WORKFLOW_NODE_TYPES.triggerMenu, label: "From the menu", config: { key: "menu" } },
    { id: "g", nodeType: WORKFLOW_NODE_TYPES.triggerMobile, label: "From the phone", config: { key: "phone" } },
    { id: "h", nodeType: WORKFLOW_NODE_TYPES.triggerCron, label: "Nightly", config: { key: "night" } },
    { id: "i", nodeType: WORKFLOW_NODE_TYPES.triggerManual, config: { key: 7 } },
]);

describe("triggerOptionsOf", () => {
    it("offers the keyed manual triggers, each key once, the key trimmed", () => {
        expect(triggerOptionsOf(WORKFLOW, "manual")).toEqual([
            { key: "start", label: "Start by hand" },
            { key: "retry", label: "retry" },
        ]);
    });

    it("offers the triggers of the asked source only", () => {
        expect(triggerOptionsOf(WORKFLOW, "menu")).toEqual([{ key: "menu", label: "From the menu" }]);
        expect(triggerOptionsOf(WORKFLOW, "mobile")).toEqual([{ key: "phone", label: "From the phone" }]);
    });

    it("offers nothing without a workflow, without nodes or for an unknown source", () => {
        expect(triggerOptionsOf(undefined, "manual")).toEqual([]);
        expect(triggerOptionsOf(workflowWith(undefined), "manual")).toEqual([]);
        expect(triggerOptionsOf(WORKFLOW, "cron")).toEqual([]);
    });
});
