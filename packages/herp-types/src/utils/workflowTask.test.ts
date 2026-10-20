import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    WORKFLOW_TASK_DELIVERY_MODES,
    WORKFLOW_TASK_OPEN_ON,
    taskAutoOpens,
    workflowTaskDisplayTarget,
    workflowTaskKind,
    workflowTaskOpenOn,
    workflowTaskPresentation,
} from "./workflowTask.js";
import { workflowTaskAcknowledgeButtons, workflowTaskButtonBranches } from "../IWorkflow.js";

/**
 * @file Unit tests of the shared workflow task readers: node mode to `openOn` mapping (absent
 * mode keeps the inbox behaviour), the auto-open decision, the kind default, the tolerant
 * presentation and display-target readers, the acknowledge buttons and the button branches.
 */

describe("workflowTaskOpenOn", () => {
    it("maps the node modes", () => {
        assert.equal(workflowTaskOpenOn("triggerDevice"), "triggerDevice");
        assert.equal(workflowTaskOpenOn("direct"), "allDevices");
        assert.equal(workflowTaskOpenOn("inbox"), "none");
    });

    it("keeps the inbox behaviour for an absent or unknown mode", () => {
        assert.equal(workflowTaskOpenOn(undefined), "none");
        assert.equal(workflowTaskOpenOn(null), "none");
        assert.equal(workflowTaskOpenOn(""), "none");
        assert.equal(workflowTaskOpenOn("popup"), "none");
        assert.equal(workflowTaskOpenOn(1), "none");
    });

    it("passes stored task values through", () => {
        for (const openOn of WORKFLOW_TASK_OPEN_ON) assert.equal(workflowTaskOpenOn(openOn), openOn);
    });

    it("every delivery mode maps to a distinct openOn", () => {
        const mapped = WORKFLOW_TASK_DELIVERY_MODES.map(mode => workflowTaskOpenOn(mode));
        assert.equal(new Set(mapped).size, WORKFLOW_TASK_DELIVERY_MODES.length);
    });
});

describe("taskAutoOpens", () => {
    it("opens on the triggering device only where the job was fired", () => {
        assert.equal(taskAutoOpens("triggerDevice", true), true);
        assert.equal(taskAutoOpens("triggerDevice", false), false);
    });

    it("opens everywhere for allDevices and nowhere for none", () => {
        assert.equal(taskAutoOpens("allDevices", false), true);
        assert.equal(taskAutoOpens("allDevices", true), true);
        assert.equal(taskAutoOpens("none", true), false);
        assert.equal(taskAutoOpens("none", false), false);
    });
});

describe("workflowTaskKind", () => {
    it("reads the known kinds and defaults to form", () => {
        assert.equal(workflowTaskKind("display"), "display");
        assert.equal(workflowTaskKind("form"), "form");
        assert.equal(workflowTaskKind(undefined), "form");
        assert.equal(workflowTaskKind("code"), "form");
    });
});

describe("workflowTaskPresentation", () => {
    it("reads a full hint and copies the options", () => {
        const options = { formats: ["qr", "ean13"], pattern: "^A" };
        const read = workflowTaskPresentation({ renderer: " scanner ", field: "code", options, extra: 1 });
        assert.deepEqual(read, { renderer: "scanner", field: "code", options });
        assert.notEqual(read?.options, options);
    });

    it("is no hint without a usable renderer", () => {
        assert.equal(workflowTaskPresentation(undefined), undefined);
        assert.equal(workflowTaskPresentation("scanner"), undefined);
        assert.equal(workflowTaskPresentation([{ renderer: "scanner" }]), undefined);
        assert.equal(workflowTaskPresentation({ renderer: "" }), undefined);
        assert.equal(workflowTaskPresentation({ renderer: "   " }), undefined);
        assert.equal(workflowTaskPresentation({ renderer: 3 }), undefined);
        assert.equal(workflowTaskPresentation({ renderer: "x".repeat(65) }), undefined);
    });

    it("drops an unusable field and non-object options", () => {
        assert.deepEqual(workflowTaskPresentation({ renderer: "scanner", field: 7, options: ["qr"] }), { renderer: "scanner" });
        assert.deepEqual(workflowTaskPresentation({ renderer: "scanner", field: "", options: "qr" }), { renderer: "scanner" });
    });
});

describe("workflowTaskButtonBranches", () => {
    it("is the default branch plus every custom button in order", () => {
        assert.deepEqual(workflowTaskButtonBranches({}), ["default"]);
        assert.deepEqual(workflowTaskButtonBranches({
            buttons: [{ key: "decline", submit: false }, { key: "submit" }, { key: "later" }, { key: "decline" }, { label: "no key" }],
        }), ["default", "decline", "later"]);
    });
});

describe("workflowTaskDisplayTarget", () => {
    it("reads contentId and display", () => {
        assert.deepEqual(
            workflowTaskDisplayTarget({ contentId: "Content__sales__orders.1", display: "Display.2", extra: 1 }),
            { contentId: "Content__sales__orders.1", display: "Display.2" },
        );
    });

    it("is no target without a usable contentId and drops an unusable display", () => {
        assert.equal(workflowTaskDisplayTarget(undefined), undefined);
        assert.equal(workflowTaskDisplayTarget(["Content__sales__orders.1"]), undefined);
        assert.equal(workflowTaskDisplayTarget({ contentId: "  " }), undefined);
        assert.equal(workflowTaskDisplayTarget({ contentId: 7, display: "Display.2" }), undefined);
        assert.deepEqual(workflowTaskDisplayTarget({ contentId: "Content__sales__orders.1", display: 3 }), { contentId: "Content__sales__orders.1" });
    });
});

describe("workflowTaskAcknowledgeButtons", () => {
    it("defaults to one OK button", () => {
        assert.deepEqual(workflowTaskAcknowledgeButtons(undefined), [{ key: "submit", submit: true, label: "OK" }]);
    });

    it("keeps configured labels and custom buttons", () => {
        assert.deepEqual(workflowTaskAcknowledgeButtons([{ key: "later", label: "Later" }, { key: "submit", label: "Seen" }]), [
            { key: "later", label: "Later", submit: true },
            { key: "submit", label: "Seen", submit: true },
        ]);
    });
});
