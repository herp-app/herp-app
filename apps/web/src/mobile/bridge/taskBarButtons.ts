import type { IWorkflowTaskButton } from "herp-types";
import type { MobileTaskButton } from "herp-core";
import { WORKFLOW_TASK_SUBMIT_KEY } from "herp-types";
import { MOBILE_TASK_BUTTONS_MAX, toMobileTaskButton } from "herp-core";

/**
 * @file Pure mapping of a workflow task's effective buttons to the entries of the bridge's
 * `taskButtons` message (the shell's native task bar): label resolved like the desktop button,
 * the standard submit button marked primary, unusable and surplus entries dropped.
 */

/**
 * The bar entries of a task's buttons, in order. The label is the configured one, else "Save"
 * (already translated, passed in) for the standard submit button, else the key — like
 * `WorkflowTaskButton`. The standard submit button is the primary one. An entry the bridge contract
 * cannot carry (unusable key, duplicate key) is dropped, and at most `MOBILE_TASK_BUTTONS_MAX`
 * entries are kept, so the result always passes `parseMobilePageMessage`.
 */
export function toTaskBarButtons(buttons: ReadonlyArray<IWorkflowTaskButton>, saveLabel: string): MobileTaskButton[] {
    const entries: MobileTaskButton[] = [];
    for (const button of buttons) {
        if (entries.length >= MOBILE_TASK_BUTTONS_MAX) break;
        if (entries.some((entry) => entry.key === button.key)) continue;
        const isSubmit = button.key === WORKFLOW_TASK_SUBMIT_KEY;
        const entry = toMobileTaskButton({
            key: button.key,
            label: button.label || (isSubmit ? saveLabel : button.key),
            color: button.color,
            icon: button.icon,
            primary: isSubmit,
        });
        if (entry) entries.push(entry);
    }
    return entries;
}
