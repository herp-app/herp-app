import type { ReactElement } from "react";
import { useRef } from "react";
import styles from "./ResizeHandle.module.css";

/**
 * @file The resize handle of a panel (left menu, sidebar rail, designer sidebar): a separator on the
 * edge of the panel that faces the page. Drag it, or focus it and use the arrow keys. Every handle of
 * the app is this one, so they look and behave the same. It lies over the edge, half on each side,
 * so the panel it sits in must be positioned and must not clip it (the panel's own scroll area is an
 * inner element, else the handle would sit inside the scroll bar and scroll away).
 */

/** Width step of the arrow keys (px). */
const KEY_STEP = 16;

type Props = {
    /** The edge of the panel the handle sits on: the one that faces the page. */
    edge: "left" | "right";
    /** The panel's width now (px). */
    width: number;
    /** Accessible name, already translated. */
    label: string;
    /** Called with the width the person asks for; the owner clamps it. */
    onChange: (width: number) => void;
};

export default function ResizeHandle({ edge, width, label, onChange }: Props): ReactElement {
    const start = useRef<{ x: number; width: number } | null>(null);
    // A move away from the panel makes it wider: to the right on a right edge, to the left on a left one.
    const direction = edge === "right" ? 1 : -1;
    return (
        <div
            className={styles.handle}
            data-edge={edge}
            role="separator"
            aria-orientation="vertical"
            aria-label={label}
            aria-valuenow={width}
            tabIndex={0}
            onPointerDown={(event) => {
                start.current = { x: event.clientX, width };
                event.currentTarget.setPointerCapture(event.pointerId);
                event.preventDefault();
            }}
            onPointerMove={(event) => {
                if (start.current) onChange(start.current.width + direction * (event.clientX - start.current.x));
            }}
            onPointerUp={(event) => {
                start.current = null;
                event.currentTarget.releasePointerCapture(event.pointerId);
            }}
            onPointerCancel={() => { start.current = null; }}
            onKeyDown={(event) => {
                if (event.key === "ArrowRight") onChange(width + direction * KEY_STEP);
                else if (event.key === "ArrowLeft") onChange(width - direction * KEY_STEP);
                else return;
                event.preventDefault();
            }}
        />
    );
}
