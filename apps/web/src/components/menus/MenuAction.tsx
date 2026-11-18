import type { IMenu, IValues } from "herp-types";
import { useMemo } from "react";
import { Tooltip } from "@mui/material";
import ActionDelete from "./actions/DeleteAction";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import { canOpenInNewTab, isNewTabClick, preventMiddleScroll } from "../../app/tabs/newTabClick";
import useDataContextResolver from "../../app/dataContext/useDataContextResolver";
import { withoutUnresolved } from "../../app/dataContext/unresolvedContext";
import useWorkflowMenuTrigger from "./useWorkflowMenuTrigger";
import WorkflowTriggerStatusIcon from "./WorkflowTriggerStatusIcon";
import { getHid } from "../../utils/helper";

/**
 * @file A menu entry's click target: navigates with the resolved prefill, fires the workflow trigger
 * of a workflow arm, or deletes. A Cmd/Ctrl-click or a middle click opens a page arm without prefill
 * in a new tab.
 */

type Props = {
    children: React.ReactNode;
    menu: IMenu;
    beforeOnClick?: () => void;
    item?: IValues;
    /** Render the delete confirmation here (default). False when the action
     *  sits in a popup menu that closes on click: the menu's owner renders the
     *  dialog outside the popup then, so it outlives the closed menu. */
    withDeleteDialog?: boolean;
}

export default function MenuAction (props: Props) {
    const { children, menu, beforeOnClick, item, withDeleteDialog = true } = props;
    const { go, openInNewTab } = useTabNavigate();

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

    // Drop empty values (and any pill without a value — never its
    // "Could not resolve …" placeholder) from the resolved prefill before navigating.
    const getPrefill = (): IValues => {
        const prefill: IValues = { _hid: "" };
        for (const [k, v] of Object.entries(withoutUnresolved(resolvedPrefill, unresolvedPrefill) ?? {})) {
            if (k !== "_hid" && v !== undefined && v !== null && v !== "") prefill[k] = v;
        }
        return prefill;
    };

    // A prefill travels through the source tab's data context, so only an
    // action without one opens in a new tab (canOpenInNewTab checks it).
    const newTabAllowed = canOpenInNewTab(menu);

    const openInNewTabOnClick = (e: React.MouseEvent<HTMLDivElement>): boolean => {
        if (!newTabAllowed || !isNewTabClick(e)) return false;
        // Keep the click from reaching a surrounding row, which would open it again.
        e.preventDefault();
        e.stopPropagation();
        if (beforeOnClick) beforeOnClick();
        openInNewTab(menu, { item: item as { _hid: string } | undefined });
        return true;
    };

    const onClickHandler = (e: React.MouseEvent<HTMLDivElement>) => {
        if (openInNewTabOnClick(e)) return;
        if (beforeOnClick) beforeOnClick();
        go(menu, item as { _hid: string } | undefined, { prefill: getPrefill() });
    };

    return <>
        <div
            onClick={onClickHandler}
            onAuxClick={openInNewTabOnClick}
            onMouseDown={(e) => preventMiddleScroll(e, newTabAllowed)}
        >
            {children}
        </div>
        {menu.action.delete && withDeleteDialog && <ActionDelete />}
    </>
}
