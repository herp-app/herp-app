import type { IMenu } from "herp-types";
import { Button, Tooltip } from "@mui/material";
import Icon from "../../ui/Icon";
import { useT } from "../translation/Translation";
import useWorkflowMenuTrigger from "./useWorkflowMenuTrigger";
import WorkflowTriggerStatusIcon from "./WorkflowTriggerStatusIcon";

/**
 * Toolbar/header rendering of a workflow menu action (views, displays,
 * forms): a button with inline run-status icons. All behavior — record from
 * the data context, entity gate, execute permission, live job status —
 * lives in the shared useWorkflowMenuTrigger hook; generic menu placements
 * (kanban cards, table rows, markdown links) route through MenuAction with
 * the same hook.
 */
export default function WorkflowActionButton({ action, contentId }: { action: IMenu; contentId?: string }) {
    const t = useT();
    // An explicitly passed record (form/display header) wins over the
    // ambient data context — create mode passes none and falls back.
    const trigger = useWorkflowMenuTrigger(action, contentId);

    if (!trigger.visible) return null;

    const button = <Button
        startIcon={action.icon ? <Icon>{action.icon}</Icon> : null}
        endIcon={<WorkflowTriggerStatusIcon status={trigger.status} />}
        disabled={trigger.disabled}
        onClick={trigger.start}
    >
        {t(action.label)}
    </Button>;

    // Disabled buttons swallow pointer events — wrap in a span so the
    // explanatory tooltip still shows.
    if (trigger.tooltip) {
        return <Tooltip title={trigger.tooltip}><span>{button}</span></Tooltip>;
    }
    return button;
}
