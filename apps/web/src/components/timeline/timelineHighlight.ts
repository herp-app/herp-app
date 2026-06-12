import { atom } from "jotai";

/**
 * Timeline entry hid (e.g. a comment) to scroll to and briefly flash — set when
 * opening a notification's source via its deep-link, read by the timeline rows.
 * Cleared once the matching entry has flashed.
 */
export const timelineHighlightAtom = atom<string>("");
timelineHighlightAtom.debugLabel = "Timeline:highlight";
