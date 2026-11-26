import type { AccentColor } from "herp-ui";
import type { IFormEditor, IFormState, IPresentUser } from "herp-types";
import { getHid } from "../../../utils/helper";
import { isHumanUser } from "../../../utils/userTypes";

/**
 * @file Presence of a form field (designer's idea A, agreed with Johannes 2026-11-26): who else is in
 * the field now and who changed it, merged into one entry per person, and the accent colour a person
 * shows in (their avatar and the ring around the field they are in). Pure, so FieldPresence and Field
 * share it and the specs need no form.
 */

export interface FieldPresenceEntry {
    hid: string;
    user: IPresentUser;
    /** In the field right now (never the viewer). */
    here: boolean;
    /** Changed the field in this collaboration. */
    changed: boolean;
}

interface ResolveInput {
    focus: ReadonlyArray<IFormEditor> | undefined;
    edits: ReadonlyArray<IFormEditor> | undefined;
    presence: IFormState["presence"];
    collaborators: IFormState["collaborators"];
    /** Hid of the viewer, who is never shown as "in the field". */
    selfHid: string;
    /** The form is a collaboration: only then are changes by person tracked. */
    collaborating: boolean;
    /** Leave bots and system users out (the app's "only human users" setting). */
    onlyHumans: boolean;
}

/** Everyone to show beside a field, people in it first, each once. */
export function resolveFieldPresence(input: ResolveInput): FieldPresenceEntry[] {
    const entries = new Map<string, FieldPresenceEntry>();
    const add = (userId: IFormEditor["userId"], pool: ReadonlyArray<{ user: IPresentUser }>, flag: "here" | "changed") => {
        const hid = getHid(userId);
        if (!hid) return;
        const known = entries.get(hid);
        if (known) {
            known[flag] = true;
            return;
        }
        const user = pool.find((entry) => getHid(entry.user._hid) === hid)?.user;
        if (!user || (input.onlyHumans && !isHumanUser(user))) return;
        entries.set(hid, { hid, user, here: flag === "here", changed: flag === "changed" });
    };
    for (const { userId } of input.focus ?? []) {
        if (getHid(userId) !== input.selfHid) add(userId, input.presence, "here");
    }
    if (input.collaborating) {
        for (const { userId } of input.edits ?? []) add(userId, input.collaborators, "changed");
    }
    return [...entries.values()];
}

/** Accents a person can show in: not the focus blue, nor the colours of states (error, changed) or grey. */
const PERSON_ACCENTS: ReadonlyArray<AccentColor> = ["teal", "secondary", "indigo", "green", "pink", "brown"];

/** The accent of a person, the same on every field and for every viewer. */
export function presenceAccent(hid: string): AccentColor {
    let hash = 0;
    for (let index = 0; index < hid.length; index++) hash = (hash * 31 + hid.charCodeAt(index)) >>> 0;
    return PERSON_ACCENTS[hash % PERSON_ACCENTS.length]!;
}
