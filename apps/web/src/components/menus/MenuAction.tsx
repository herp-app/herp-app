import type { IMenu, IValues } from "herp-types";
import { useMemo } from "react";
import { Tooltip } from "@mui/material";
import ActionDelete from "./actions/DeleteAction";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import useDataContextResolver from "../../app/dataContext/useDataContextResolver";
import { withoutUnresolved } from "../../app/dataContext/unresolvedContext";
import useWorkflowMenuTrigger from "./useWorkflowMenuTrigger";
import WorkflowTriggerStatusIcon from "./WorkflowTriggerStatusIcon";
import { getHid } from "../../utils/helper";

/**
 * @file A menu entry's click target: navigates with the resolved prefill, fires the workflow trigger
 * of a workflow arm, or deletes.
 */

type Props = {
    children: React.ReactNode;
    menu: IMenu;
    beforeOnClick?: () => void;
    item?: IValues;
}

export default function MenuAction (props: Props) {
    const { children, menu, beforeOnClick, item} = props;
    const { go } = useTabNavigate();

    // Resolve the menu's prefill mapping (`{ field: <herp-expression> }`) against
    // the current data context — so e.g. "{{contentId}}" yields the open record
    // (the timeline's parent). Resolution happens HERE, where the source context
    // lives; `go` just transports the resolved values to the create-form.
    const prefillInput = useMemo<IValues | undefined>(() => {
        const prefill = menu && typeof menu === "object" ? menu.prefill : undefined;
        if (!prefill || prefill.length === 0) return undefined;
        const input: IValues = { _hid: "" };
        for (const p of prefill) if (p.field) input[p.field] = p.source;
        return input;
    }, [menu]);
    const { resolved: resolvedPrefill, unresolved: unresolvedPrefill } = useDataContextResolver<IValues>(prefillInput);

    // Workflow arm: fires the trigger instead of navigating (inert for every
    // other arm). The passed row/card record wins over the ambient context.
    const workflowTrigger = useWorkflowMenuTrigger(
        menu && typeof menu === "object" ? menu : undefined,
        item?._hid ? getHid(item) : undefined,
    );

    // `menu` can arrive in an unpopulated form (just a hid string or an
    // object whose `action` block hasn't been resolved yet, e.g. when a
    // view's `rowActions` reference a freshly-created menu the
    // `/menus` cache hasn't refetched). Render the children inertly
    // rather than crashing the whole row on `menu.action.delete`.
    if (!menu || typeof menu !== 'object' || !menu.action) {
        return <>{children}</>;
    }

    if (workflowTrigger.isWorkflowAction) {
        if (!workflowTrigger.visible) return null;
        const wrapped = <div
            onClick={() => { if (!workflowTrigger.disabled) workflowTrigger.start(); }}
            style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                ...(workflowTrigger.disabled ? { opacity: 0.5, cursor: "default" } : {}),
            }}
        >
            {children}
            <WorkflowTriggerStatusIcon status={workflowTrigger.status} />
        </div>;
        // The tooltip carries the gate hint and the live run status
        // ("Running", "Waiting for user input", "Failed: …").
        return workflowTrigger.tooltip
            ? <Tooltip title={workflowTrigger.tooltip}><span>{wrapped}</span></Tooltip>
            : wrapped;
    }

    const onClickHandler = () => {
        if (beforeOnClick) beforeOnClick();
        // Drop empty values (and any pill without a value — never its
        // "Could not resolve …" placeholder) from the resolved prefill before navigating.
        const prefill: IValues = { _hid: "" };
        for (const [k, v] of Object.entries(withoutUnresolved(resolvedPrefill, unresolvedPrefill) ?? {})) {
            if (k !== "_hid" && v !== undefined && v !== null && v !== "") prefill[k] = v;
        }
        go(menu, item as { _hid: string } | undefined, { prefill });
    };

    return <>
        <div onClick={onClickHandler}>
            {children}
        </div>
        {menu.action.delete && <ActionDelete />}
    </>
}
