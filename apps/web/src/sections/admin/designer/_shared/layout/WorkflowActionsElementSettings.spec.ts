import type { IValues } from "herp-types";
import { describe, expect, it } from "vitest";
import { cleanWorkflowActionsSettings } from "./WorkflowActionsElementSettings";

/**
 * @file Spec of what the workflow actions element stores from its settings form: only what differs
 * from its defaults (no empty title or group, no `button` look, no empty list), and the left-out
 * workflows as hids, also when the form hands populated references.
 */

const W = "Workflow.6b03a00000000000000000b2";

describe("cleanWorkflowActionsSettings", () => {
    it("stores nothing for the defaults", () => {
        expect(cleanWorkflowActionsSettings({ _hid: "", title: "", style: "button", group: " ", exclude: [] } as unknown as IValues)).toEqual({});
    });

    it("stores the title, the link look, the group and the left-out workflows as hids", () => {
        const values = { _hid: "", title: " Next steps ", style: "link", group: "Offer", exclude: [{ _hid: W }, W, ""] } as unknown as IValues;
        expect(cleanWorkflowActionsSettings(values)).toEqual({ title: "Next steps", style: "link", group: "Offer", exclude: [W, W] });
    });
});
