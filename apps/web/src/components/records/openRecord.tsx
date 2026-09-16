import type { OpenRecordOptions } from "herp-widget/contract";
import { useCallback } from "react";
import { atom, useAtomValue, useSetAtom } from "jotai";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import RecordModal from "./RecordModal";

/**
 * The records currently opened in a modal (newest last). Global, so a modal can be requested
 * from anywhere — a widget deep in a form, a palette entry — and rendered once by
 * {@link RecordModalHost} at the app root, where it nests into the modal stack like any other.
 */
export const openRecordsAtom = atom<Array<string>>([]);

const pushRecordAtom = atom(null, (get, set, hid: string) => {
    const current = get(openRecordsAtom);
    if (current.includes(hid)) return;
    set(openRecordsAtom, [...current, hid]);
});

const closeRecordAtom = atom(null, (get, set, hid: string) => {
    set(openRecordsAtom, get(openRecordsAtom).filter((entry) => entry !== hid));
});

/**
 * Opens any record by its hid: with its entity's default display in a modal over the current tab
 * (default), or through the entity's default menu in a new tab / split pane. The host's
 * implementation of the `herp-widget` runtime's `useOpenRecord`.
 */
export function useOpenRecord(): (hid: string, options?: OpenRecordOptions) => void {
    const push = useSetAtom(pushRecordAtom);
    const { goToContent } = useTabNavigate();
    return useCallback((hid: string, options?: OpenRecordOptions) => {
        if (!hid) return;
        const mode = options?.mode ?? "modal";
        if (mode === "modal") {
            push(hid);
            return;
        }
        void goToContent(hid, { target: mode === "pane" ? "newPane" : "newTab" });
    }, [push, goToContent]);
}

/** Renders the requested record modals; mounted once at the app root next to the modal root. */
export function RecordModalHost() {
    const hids = useAtomValue(openRecordsAtom);
    const close = useSetAtom(closeRecordAtom);
    return (
        <>
            {hids.map((hid) => <RecordModal key={hid} hid={hid} onClose={() => close(hid)} />)}
        </>
    );
}
