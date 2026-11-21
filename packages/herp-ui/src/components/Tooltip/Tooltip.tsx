import * as React from "react";
import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import styles from "./Tooltip.module.css";

/**
 * @file herp-ui Tooltip: a short visual label on hover and keyboard focus, on Base UI Tooltip, the
 * counterpart of MUI's Tooltip with the same shape: `title` plus one child element that becomes the
 * trigger, and `placement` with MUI's twelve values. As in MUI, a text `title` also becomes the
 * child's `aria-label` when the child has no accessible name of its own, so an icon-only button
 * wrapped in a Tooltip is named. An empty title renders the child alone. The child must accept a ref
 * and spread its props onto a DOM element (every herp-ui component does). Base UI turns tooltips off
 * for touch input; content that matters must not live only in a tooltip.
 */

/** MUI's placements: side, optionally with `-start` / `-end` alignment. */
export type TooltipPlacement =
    | "top" | "top-start" | "top-end"
    | "bottom" | "bottom-start" | "bottom-end"
    | "left" | "left-start" | "left-end"
    | "right" | "right-start" | "right-end";

export interface TooltipProps {
    /** The label; already translated. Empty (`""`, `null`, `undefined`) renders no tooltip. */
    title: React.ReactNode;
    /** The trigger: one element that accepts a ref, e.g. an IconButton. */
    children: React.ReactElement;
    /** Where the tooltip opens; default `bottom`, as in MUI. It flips when there is no room. */
    placement?: TooltipPlacement;
    /** Hover delay before opening, in ms; default 100, as in MUI. */
    enterDelay?: number;
    /** Delay before closing after the pointer leaves, in ms; default 0. */
    leaveDelay?: number;
    /** Controlled open state; leave `undefined` for the usual hover / focus behaviour. */
    open?: boolean;
    /** Called when the tooltip wants to open or close. */
    onOpenChange?: (open: boolean) => void;
    /** Keeps the tooltip from opening, without touching the child. */
    disabled?: boolean;
}

type Side = "top" | "bottom" | "left" | "right";
type Align = "start" | "center" | "end";

function toSideAndAlign(placement: TooltipPlacement): { side: Side; align: Align } {
    const [side, align] = placement.split("-") as [Side, "start" | "end" | undefined];
    return { side, align: align ?? "center" };
}

/** A title worth showing: React renders nothing for these values anyway. */
function hasTitle(title: React.ReactNode): boolean {
    return title !== undefined && title !== null && title !== false && title !== "";
}

interface LabelledProps {
    "aria-label"?: string;
    "aria-labelledby"?: string;
}

export function Tooltip(props: TooltipProps) {
    const {
        title,
        children,
        placement = "bottom",
        enterDelay = 100,
        leaveDelay = 0,
        open,
        onOpenChange,
        disabled = false,
    } = props;

    if (!hasTitle(title)) {
        return children;
    }

    // A text title names an otherwise unnamed trigger, like MUI's Tooltip does.
    let trigger = children;
    if (typeof title === "string" && React.isValidElement<LabelledProps>(children)) {
        const { "aria-label": label, "aria-labelledby": labelledBy } = children.props;
        if (label === undefined && labelledBy === undefined) {
            trigger = React.cloneElement(children, { "aria-label": title });
        }
    }

    const { side, align } = toSideAndAlign(placement);

    return (
        <BaseTooltip.Root
            open={open}
            onOpenChange={onOpenChange ? (next: boolean) => onOpenChange(next) : undefined}
            disabled={disabled}
        >
            <BaseTooltip.Trigger render={trigger} delay={enterDelay} closeDelay={leaveDelay} />
            <BaseTooltip.Portal>
                <BaseTooltip.Positioner side={side} align={align} sideOffset={6} className={styles.positioner}>
                    <BaseTooltip.Popup className={styles.popup}>{title}</BaseTooltip.Popup>
                </BaseTooltip.Positioner>
            </BaseTooltip.Portal>
        </BaseTooltip.Root>
    );
}

Tooltip.displayName = "Tooltip";
