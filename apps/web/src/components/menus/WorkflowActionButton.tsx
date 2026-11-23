import type { IMenu } from "herp-types";
import { Button, Icon, Tooltip } from "herp-ui";
import { useT } from "../translation/Translation";
import useWorkflowMenuTrigger from "./useWorkflowMenuTrigger";
import WorkflowTriggerStatusIcon from "./WorkflowTriggerStatusIcon";

/**
 * @file Toolbar/header rendering of a workflow menu action (views, displays,
 * forms): a herp-ui text Button with inline run-status icons; a locked one stays
 * focusable so its tooltip says why. All behavior — record from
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

    return <Tooltip title={trigger.tooltip}>
        <Button
            startIcon={action.icon ? <Icon name={action.icon} size="md" /> : undefined}
            endIcon={<WorkflowTriggerStatusIcon status={trigger.status} />}
            disabled={trigger.disabled}
            focusableWhenDisabled
            onClick={trigger.start}
        >
            {t(action.label)}
        </Button>
    </Tooltip>;
}
