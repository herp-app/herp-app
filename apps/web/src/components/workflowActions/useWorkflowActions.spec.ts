import type { IWorkflowMenuTrigger } from "herp-types";
import { describe, expect, it } from "vitest";
import { filterWorkflowActions } from "./useWorkflowActions";

/**
 * @file Specs of the element's choice of workflow actions: every action without settings; only the
 * actions of the chosen group; never the actions of an excluded workflow; both together.
 */

const A = "Workflow.6b03a00000000000000000b2";
const B = "Workflow.6b03a00000000000000000b3";
const ACTIONS: IWorkflowMenuTrigger[] = [
    { workflow: A, trigger: "offer-pdf", label: "Create offer", group: "Offer" },
    { workflow: A, trigger: "offer-mail", label: "Send offer", group: "Offer" },
    { workflow: B, label: "Create order" },
] as IWorkflowMenuTrigger[];

const labels = (actions: IWorkflowMenuTrigger[] | undefined) => actions?.map((action) => action.label);

describe("filterWorkflowActions", () => {
    it("keeps every action without settings and passes a list that still loads", () => {
        expect(labels(filterWorkflowActions(ACTIONS, {}))).toEqual(["Create offer", "Send offer", "Create order"]);
        expect(filterWorkflowActions(undefined, { group: "Offer" })).toBeUndefined();
    });

    it("keeps only the actions of the chosen group", () => {
        expect(labels(filterWorkflowActions(ACTIONS, { group: "Offer" }))).toEqual(["Create offer", "Send offer"]);
    });

    it("leaves out the actions of an excluded workflow, also together with a group", () => {
        expect(labels(filterWorkflowActions(ACTIONS, { exclude: [A] }))).toEqual(["Create order"]);
        expect(labels(filterWorkflowActions(ACTIONS, { group: "Offer", exclude: [A] }))).toEqual([]);
    });
});
