import * as React from "react";
import { Popover as BasePopover } from "@base-ui/react/popover";
import { cx } from "../../utils/cx";
import type { TooltipPlacement } from "../Tooltip/Tooltip";
import styles from "./Popover.module.css";

/**
 * @file herp-ui Popover: a paper panel that opens at an element, on Base UI Popover, the counterpart
 * of MUI's Popover with its controlled shape: `open`, `anchorEl` and `onClose`. Where it opens is
 * `placement` (the Tooltip's twelve values) instead of MUI's `anchorOrigin` / `transformOrigin`
 * pairs. Base UI moves focus into the panel, returns it on close and closes on outside press or
 * Escape. The content brings its own padding and layout; `className` sets e.g. a width.
 */

export interface PopoverProps {
    /** Whether the popover is open. */
    open: boolean;
    /** The element it opens at, usually the button that was clicked. */
    anchorEl: Element | null;
    /** Called when the popover wants to close (outside press, Escape). */
    onClose: () => void;
    /** Where it opens relative to `anchorEl`; default `bottom-start`. It flips when there is no room. */
    placement?: TooltipPlacement;
    /** Accessible name of the panel, already translated; or give the content a heading. */
    "aria-label"?: string;
    children: React.ReactNode;
    /** Class on the panel (e.g. a width); the panel has no outer margin. */
    className?: string;
}

export function Popover(props: PopoverProps) {
    const { open, anchorEl, onClose, placement = "bottom-start", "aria-label": ariaLabel, children, className } = props;
    const [side, alignPart] = placement.split("-") as ["top" | "bottom" | "left" | "right", "start" | "end" | undefined];

    return (
        <BasePopover.Root
            open={open}
            onOpenChange={(next: boolean) => {
                if (!next) onClose();
            }}
        >
            <BasePopover.Portal>
                <BasePopover.Positioner
                    anchor={anchorEl}
                    side={side}
                    align={alignPart ?? "center"}
                    sideOffset={4}
                    className={styles.positioner}
                >
                    <BasePopover.Popup className={cx(styles.popup, className)} aria-label={ariaLabel}>
                        {children}
                    </BasePopover.Popup>
                </BasePopover.Positioner>
            </BasePopover.Portal>
        </BasePopover.Root>
    );
}

Popover.displayName = "Popover";
