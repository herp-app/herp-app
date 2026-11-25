import type { IWorkflowTaskButton } from "herp-types";
import { Button, type ButtonProps } from "herp-ui";
import { WORKFLOW_TASK_SUBMIT_KEY } from "herp-types";
import { Icon } from "@mui/material";
import T, { translateKnown } from "../translation/Translation";

/**
 * @file One configured workflow task button (label, icon, palette colour) of the desktop task
 * dialog. The mobile task screen renders none: its buttons go to the shell's native task bar
 * (`mobile/bridge/useShellTaskBar`).
 */

const BUTTON_COLORS = ["primary", "secondary", "error", "warning", "success", "info"] as const;
type ButtonColor = typeof BUTTON_COLORS[number];

/** The button's configured MUI palette colour; primary for anything unknown. */
export function workflowTaskButtonColor(button: IWorkflowTaskButton): ButtonColor {
    return BUTTON_COLORS.find((color) => color === button.color) ?? "primary";
}

/** The herp-ui tone of a configured colour: error and warning keep theirs, the other palette
 *  colours (secondary, success, info) read as primary, the kit has no tone for them. */
function kitButtonColor(color: ButtonColor): ButtonProps["color"] {
    return color === "error" || color === "warning" ? color : "primary";
}

type Props = {
    button: IWorkflowTaskButton;
    onPress: (button: IWorkflowTaskButton) => void;
    disabled?: boolean;
    size?: ButtonProps["size"];
    fullWidth?: boolean;
};

/**
 * One configured button of a workflow task form: colour, icon and label from the node's button
 * list. The default submit button is the contained one and reads "Save" without a label. A label
 * shows in the user's language when it has a translation.
 */
export default function WorkflowTaskButton({ button, onPress, disabled, size, fullWidth }: Props) {
    return (
        <Button
            color={kitButtonColor(workflowTaskButtonColor(button))}
            variant={button.key === WORKFLOW_TASK_SUBMIT_KEY ? "contained" : "outlined"}
            startIcon={button.icon ? <Icon fontSize="small">{button.icon}</Icon> : undefined}
            disabled={disabled}
            size={size}
            fullWidth={fullWidth}
            onClick={() => onPress(button)}
        >
            {button.label
                ? translateKnown(button.label)
                : button.key === WORKFLOW_TASK_SUBMIT_KEY ? <T>Save</T> : button.key}
        </Button>
    );
}
