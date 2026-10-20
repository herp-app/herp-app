import type { IWorkflowTaskButton } from "herp-types";
import { describe, it, expect } from "vitest";
import { MOBILE_TASK_BUTTONS_MAX, parseMobilePageMessage } from "herp-types/utils";
import { toTaskBarButtons } from "./taskBarButtons";

/**
 * @file Unit tests of the task bar mapping: labels like the desktop button, the standard submit
 * button as primary, unusable, duplicate and surplus buttons dropped, and the result always passing
 * the bridge contract.
 */

describe("toTaskBarButtons", () => {
    it("labels the buttons like the desktop task button and marks the submit button primary", () => {
        const buttons: IWorkflowTaskButton[] = [
            { key: "submit", submit: true },
            { key: "later", submit: true, label: "Later", color: "warning", icon: "schedule" },
            { key: "no-label", submit: false },
        ];
        expect(toTaskBarButtons(buttons, "Speichern")).toEqual([
            { key: "submit", label: "Speichern", primary: true },
            { key: "later", label: "Later", color: "warning", icon: "schedule" },
            { key: "no-label", label: "no-label" },
        ]);
    });

    it("leaves out what the shell cannot draw and drops unusable or duplicate keys", () => {
        const buttons: IWorkflowTaskButton[] = [
            { key: "submit", submit: true, label: "OK", color: "fuchsia", icon: "Bad Icon" },
            { key: "submit", submit: true, label: "Twice" },
            { key: "bad\nkey", submit: true, label: "Broken" },
            { key: "x".repeat(200), submit: true, label: "Too long" },
        ];
        expect(toTaskBarButtons(buttons, "Save")).toEqual([{ key: "submit", label: "OK", primary: true }]);
    });

    it("keeps at most the bridge's maximum and always passes the contract", () => {
        const buttons: IWorkflowTaskButton[] = Array.from({ length: MOBILE_TASK_BUTTONS_MAX + 3 }, (_, index) => ({
            key: index === 0 ? "submit" : `btn${index}`,
            submit: true,
            label: `${"Long label ".repeat(10)}${index}`,
        }));
        const entries = toTaskBarButtons(buttons, "Save");
        expect(entries).toHaveLength(MOBILE_TASK_BUTTONS_MAX);
        const message = parseMobilePageMessage({ v: 1, type: "taskButtons", session: "0123456789abcdef", buttons: entries, busy: false });
        expect(message).toEqual({ v: 1, type: "taskButtons", session: "0123456789abcdef", buttons: entries, busy: false });
    });
});
