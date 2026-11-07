import type { IMenu } from "herp-types";
import { describe, expect, it } from "vitest";
import { visibleMenus } from "./useVisibleMenus";
import { workflowTriggerInfoPath } from "./useWorkflowMenuTrigger";

/**
 * @file Unit tests of the menu visibility filter: a workflow arm whose trigger metadata for the
 * acting record was refused is left out, every other menu (other records, navigation arms) stays.
 */

const RECORD = "Content__mail__mails.65f000000000000000000003";
const OTHER_RECORD = "Content__mail__mails.65f000000000000000000004";

function workflowMenu(hid: string, workflow: string, trigger?: string): IMenu {
    return { _hid: hid, type: "menu", bundle: "mail", name: hid, label: hid, action: { _hid: "", workflow: { _hid: "", workflow, trigger } } };
}
const REPLY = workflowMenu("Menu.65f000000000000000000011", "Workflow.65f000000000000000000021", " reply ");
const ARCHIVE = workflowMenu("Menu.65f000000000000000000013", "Workflow.65f000000000000000000023");
const OPEN: IMenu = { _hid: "Menu.65f000000000000000000014", type: "menu", bundle: "mail", name: "open", label: "Open", action: { _hid: "", display: { _hid: "", type: "display", bundle: "mail", name: "mail" } } };

describe("workflowTriggerInfoPath", () => {
    it("names the workflow, the trimmed trigger key and the acting record", () => {
        expect(workflowTriggerInfoPath(REPLY, RECORD))
            .toBe(`/workflows/Workflow.65f000000000000000000021/trigger-info?source=menu&trigger=reply&contentId=${encodeURIComponent(RECORD)}`);
        expect(workflowTriggerInfoPath(ARCHIVE, undefined)).toBe("/workflows/Workflow.65f000000000000000000023/trigger-info?source=menu");
        expect(workflowTriggerInfoPath(OPEN, RECORD)).toBeUndefined();
    });
});

describe("visibleMenus", () => {
    it("leaves out a workflow arm refused for the acting record, keeps the rest in order", () => {
        const refused = new Set([workflowTriggerInfoPath(ARCHIVE, RECORD) ?? ""]);
        expect(visibleMenus([REPLY, ARCHIVE, OPEN], RECORD, refused)).toEqual([REPLY, OPEN]);
    });

    it("keeps a workflow arm refused only for another record", () => {
        const refused = new Set([workflowTriggerInfoPath(ARCHIVE, OTHER_RECORD) ?? ""]);
        expect(visibleMenus([REPLY, ARCHIVE, OPEN], RECORD, refused)).toEqual([REPLY, ARCHIVE, OPEN]);
    });
});
