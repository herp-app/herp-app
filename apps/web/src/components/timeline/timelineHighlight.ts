import { atom } from "jotai";

/**
 * @file The timeline entry a deep link points at (a mention in a comment, opened from its
 * notification): the entry to scroll to and flash, and the record whose timeline holds it. The
 * timeline rows read the entry, the sidebar rail of that record's page reads both and opens on the
 * section with the timeline, so the entry is there to scroll to.
 */

/**
 * Timeline entry hid (e.g. a comment) to scroll to and briefly flash — set when
 * opening a notification's source via its deep-link, read by the timeline rows.
 * Cleared once the matching entry has flashed.
 */
export const timelineHighlightAtom = atom<string>("");
timelineHighlightAtom.debugLabel = "Timeline:highlight";

/**
 * Hid of the record whose timeline holds the highlighted entry, set together with it. A page shows
 * the entry only for this record, so only its rail opens for the jump; "" when not known.
 */
export const timelineHighlightRecordAtom = atom<string>("");
timelineHighlightRecordAtom.debugLabel = "Timeline:highlightRecord";
