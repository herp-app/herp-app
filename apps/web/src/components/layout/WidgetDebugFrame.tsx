import type { ReactNode } from "react";
import { getHid } from "../../utils/helper";
import styles from "./WidgetDebugFrame.module.css";

/**
 * @file A test aid: with `herp.debugWidgets` = "1" in the browser's local storage, every field
 * placement of a layout gets a coloured frame with the field key and the widget it renders. This
 * makes the parts of a crowded card (the price card, say) easy to tell apart while testing. The
 * same widget always gets the same colour. Without the switch nothing is wrapped. Switch it on in
 * the browser console with `localStorage.setItem("herp.debugWidgets", "1")` and reload; remove
 * the key to switch it off.
 */

/** The local storage key of the switch. */
export const WIDGET_DEBUG_KEY = "herp.debugWidgets";

const TONES = ["amber", "green", "indigo", "pink", "red", "teal", "brown", "primary"] as const;
export type WidgetDebugTone = typeof TONES[number];

/** Whether the switch is on in this browser. A blocked storage counts as off. */
export function widgetDebugEnabled(): boolean {
    try {
        return window.localStorage.getItem(WIDGET_DEBUG_KEY) === "1";
    } catch {
        return false;
    }
}

/** The name of the widget a placement renders: its document's name, else its hid, else "default". */
function widgetName(widget: unknown): string {
    if (typeof widget === "string" && widget) return widget;
    if (typeof widget === "object" && widget !== null) {
        const name = (widget as { name?: unknown }).name;
        if (typeof name === "string" && name) return name;
        const hid = getHid(widget as { _hid?: string });
        if (hid) return hid;
    }
    return "default";
}

/** The label of a frame: the field key and the widget. */
export function widgetDebugLabel(fieldKey: string, widget: unknown): string {
    return `${fieldKey} · ${widgetName(widget)}`;
}

/** The colour of a frame, picked by the widget part of the label so a widget keeps its colour everywhere. */
export function widgetDebugTone(label: string): WidgetDebugTone {
    const widget = label.split(" · ").pop() ?? label;
    let hash = 0;
    for (let i = 0; i < widget.length; i++) {
        hash = (hash * 31 + widget.charCodeAt(i)) >>> 0;
    }
    return TONES[hash % TONES.length];
}

/** The coloured frame with its label around one field placement. */
export default function WidgetDebugFrame({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className={styles.frame} data-tone={widgetDebugTone(label)}>
            <span className={styles.label}>{label}</span>
            {children}
        </div>
    );
}
