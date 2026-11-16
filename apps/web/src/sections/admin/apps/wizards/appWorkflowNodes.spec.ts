import type { IApp } from "herp-types";
import { describe, expect, it } from "vitest";
import { workflowNodesOf } from "./appWorkflowNodes";

/**
 * @file Spec of the list of workflow nodes an app offers, as the wizards pass it to the review.
 */

describe("workflowNodesOf", () => {
    it("takes the nodes among the endpoints of the app, in their order", () => {
        const render = { path: "/node/render", label: "Render pdf" };
        const merge = { path: "/node/merge", label: "Merge" };
        const app = { endpoints: [{ node: render }, { task: { name: "sync" } }, { node: merge }] } as unknown as IApp;

        expect(workflowNodesOf(app)).toEqual([render, merge]);
    });

    it("is empty for an app without endpoints", () => {
        expect(workflowNodesOf({} as IApp)).toEqual([]);
    });
});
