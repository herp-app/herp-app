import type { IWorkflowTaskButton } from "herp-types";
import type { MobileTaskButton } from "herp-core";
import type { PageBridge } from "./pageBridge";
import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../components/translation/Translation";
import { toTaskBarButtons } from "./taskBarButtons";
import useCoveredInset from "./useCoveredInset";
import usePageOverlayOpen from "./usePageOverlayOpen";
import useRevealAboveBar from "./useRevealAboveBar";

/**
 * @file `useShellTaskBar`: hands a workflow task's buttons to the shell's native task bar instead
 * of rendering them in the page — posts `taskButtons` whenever the buttons or the busy state
 * change (an empty list when there are none, and on unmount), runs the screen's press handler for
 * the shell's `pressButton`, and reports what the shell's `viewport` inset covers of the visible
 * page (useCoveredInset) so the screen pads its content above the bar.
 *
 * A native tap is no DOM event: the focused field never blurs by itself, so a press first blurs it
 * (fields that commit on blur — number expressions, dates — save their value, the keyboard closes)
 * and runs the press one tick later. While a page overlay is open (dialog, record modal, popover,
 * autocomplete list) the bar is removed and presses are ignored — it would cover the overlay and
 * act on the form behind it. The field being typed into is kept above the bar (useRevealAboveBar).
 */

type Options = {
    bridge: Pick<PageBridge, "post" | "subscribe">;
    /** The buttons to show; an empty list removes the bar (task no longer open, nothing to press). */
    buttons: ReadonlyArray<IWorkflowTaskButton>;
    /** A press is running: the shell shows its spinner and disables the bar. */
    busy: boolean;
    /** The shell's bar pressed this button (one of `buttons`). */
    onPress: (button: IWorkflowTaskButton) => void;
};

/** What a `taskButtons` message carries, for change detection. */
function signatureOf(buttons: ReadonlyArray<MobileTaskButton>, busy: boolean): string {
    return JSON.stringify([buttons, buttons.length > 0 && busy]);
}

const NO_BAR = signatureOf([], false);

/**
 * The page side of the shell's task bar. Returns the CSS pixels the shell covers at the bottom of
 * the visible page (from its last `viewport`, 0 until one arrives).
 *
 * Nothing is posted while there never was a bar; identical states are not posted twice. A press
 * of a key the current bar does not show is ignored.
 */
export default function useShellTaskBar({ bridge, buttons, busy, onPress }: Options): number {
    const t = useT();
    const saveLabel = t("Save");
    const overlayOpen = usePageOverlayOpen();
    const entries = useMemo(
        () => (overlayOpen ? [] : toTaskBarButtons(buttons, saveLabel)),
        [buttons, saveLabel, overlayOpen],
    );
    const [shellInset, setShellInset] = useState(0);
    const bottomInset = useCoveredInset(shellInset);
    // The inset the content was padded by before an overlay removed the bar: kept while the
    // overlay is open and until the shell reports the returning bar, so the page does not jump.
    const holding = overlayOpen || (entries.length > 0 && shellInset === 0);
    const [heldInset, setHeldInset] = useState(0);
    useEffect(() => {
        if (!holding) setHeldInset(bottomInset);
    }, [holding, bottomInset]);
    useRevealAboveBar(bottomInset);

    // Latest buttons and handler, read by the stable subscription below.
    const buttonsRef = useRef(buttons);
    buttonsRef.current = buttons;
    const entriesRef = useRef(entries);
    entriesRef.current = entries;
    const onPressRef = useRef(onPress);
    onPressRef.current = onPress;
    // What the shell's bar shows now, as far as this page told it.
    const shownRef = useRef(NO_BAR);
    // A press waiting for the focused field's blur to settle.
    const pendingPressRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    useEffect(() => {
        const signature = signatureOf(entries, busy);
        if (signature === shownRef.current) return;
        const sent = bridge.post({ type: "taskButtons", buttons: entries, busy: entries.length > 0 && busy });
        if (sent) shownRef.current = signature;
    }, [bridge, entries, busy]);

    // Leaving the screen removes the bar.
    useEffect(() => () => {
        if (shownRef.current === NO_BAR) return;
        shownRef.current = NO_BAR;
        bridge.post({ type: "taskButtons", buttons: [], busy: false });
    }, [bridge]);

    useEffect(() => {
        /** The button behind `key` while the bar shows it, else undefined. */
        const shownButton = (key: string): IWorkflowTaskButton | undefined => {
            if (!entriesRef.current.some((entry) => entry.key === key)) return undefined;
            return buttonsRef.current.find((entry) => entry.key === key);
        };
        const unsubscribe = bridge.subscribe((event) => {
            if (event.type === "viewport") {
                setShellInset(event.bottomInset);
                return;
            }
            if (event.type !== "pressButton" || pendingPressRef.current !== undefined) return;
            if (!shownButton(event.key)) return;
            // Commit what the focused field still holds (blur handlers) before the press reads the form.
            const focused = document.activeElement;
            if (focused instanceof HTMLElement && focused !== document.body) focused.blur();
            pendingPressRef.current = setTimeout(() => {
                pendingPressRef.current = undefined;
                const button = shownButton(event.key);
                if (button) onPressRef.current(button);
            }, 0);
        });
        return () => {
            unsubscribe();
            if (pendingPressRef.current !== undefined) clearTimeout(pendingPressRef.current);
            pendingPressRef.current = undefined;
        };
    }, [bridge]);

    return holding ? heldInset : bottomInset;
}
