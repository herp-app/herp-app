import type { IWorkflowMenuTrigger } from "herp-types";
import type { ReactElement } from "react";
import { useContext, useEffect, useMemo } from "react";
import { Button, Icon, Text, Tooltip } from "herp-ui";
import { MenuButtonFullWidthContext } from "../fields/displayWidgets/string/FieldStringMarkdown";
import { useLayoutEmptyContent } from "../layout/LayoutEmptyContent";
import { useWorkflowTrigger } from "../menus/useWorkflowMenuTrigger";
import WorkflowTriggerStatusIcon from "../menus/WorkflowTriggerStatusIcon";
import { useHostRecordHid } from "../timeline/useTimeline";
import { useT } from "../translation/Translation";
import useWorkflowActions from "./useWorkflowActions";
import styles from "./LayoutWorkflowActions.module.css";

/**
 * @file The `workflowActions` layout element: the workflows a person can start for the record the
 * page shows. It takes the record from the data context, like a timeline does, and lists the menu
 * triggers of the record's entity (`useWorkflowActions`): one button per trigger with its icon and
 * run status, grouped under the triggers' own groups and in their order. A press starts the trigger
 * for the record (`useWorkflowTrigger`: entity gate, once per record, live status). The tooltip is
 * the trigger's description, or the reason while the button is locked. Without a record or without
 * any trigger it shows nothing and reports itself empty to its layout.
 */

type Group = { name: string | undefined; actions: IWorkflowMenuTrigger[] };

/** Consecutive actions of one group; the list arrives sorted, ungrouped first. */
function groupsOf(actions: ReadonlyArray<IWorkflowMenuTrigger>): Group[] {
    const groups: Group[] = [];
    for (const action of actions) {
        const last = groups[groups.length - 1];
        if (last && last.name === action.group) last.actions.push(action);
        else groups.push({ name: action.group, actions: [action] });
    }
    return groups;
}

export default function LayoutWorkflowActions({ title }: { title?: string }): ReactElement | null {
    const t = useT();
    const recordHid = useHostRecordHid() || undefined;
    const { actions } = useWorkflowActions(recordHid);
    const fullWidth = useContext(MenuButtonFullWidthContext);
    const groups = useMemo(() => groupsOf(actions ?? []), [actions]);

    // Where the layout hides empty fields, a list without any action counts as empty. Not while it loads.
    const emptyContent = useLayoutEmptyContent();
    const setEmpty = emptyContent?.setEmpty;
    const empty = actions === undefined ? undefined : actions.length === 0;
    useEffect(() => {
        if (empty !== undefined) setEmpty?.(empty);
    }, [empty, setEmpty]);

    if (!recordHid || !actions || actions.length === 0) return null;

    return (
        <div className={styles.root} data-full-width={fullWidth ? "" : undefined}>
            {title ? <Text variant="subtitle2">{t(title)}</Text> : null}
            {groups.map((group) => (
                <div key={group.name ?? ""} className={styles.group}>
                    {group.name !== undefined && <Text className={styles.groupLabel} variant="caption" color="muted">{t(group.name)}</Text>}
                    {group.actions.map((action) => (
                        <WorkflowActionButton key={`${action.workflow}:${action.trigger ?? ""}`} action={action} recordHid={recordHid} fullWidth={fullWidth} />
                    ))}
                </div>
            ))}
        </div>
    );
}

/** One workflow action as a button: icon, label, run status; locked with its reason as the tooltip. */
function WorkflowActionButton({ action, recordHid, fullWidth }: { action: IWorkflowMenuTrigger; recordHid: string; fullWidth: boolean }): ReactElement | null {
    const t = useT();
    const target = useMemo(() => ({ workflow: action.workflow, trigger: action.trigger }), [action.workflow, action.trigger]);
    const trigger = useWorkflowTrigger(target, recordHid);
    // The metadata read was refused: the person may not start it after all.
    if (!trigger.visible) return null;

    return (
        <Tooltip title={trigger.tooltip || (action.description ? t(action.description) : "")}>
            <Button
                variant="outlined"
                size={fullWidth ? "medium" : "small"}
                fullWidth={fullWidth}
                className={fullWidth ? styles.buttonFull : undefined}
                startIcon={action.icon ? <Icon name={action.icon} size="md" /> : undefined}
                endIcon={<WorkflowTriggerStatusIcon status={trigger.status} />}
                disabled={trigger.disabled}
                focusableWhenDisabled
                onClick={trigger.start}
            >
                {t(action.label)}
            </Button>
        </Tooltip>
    );
}
