import type { IFormFieldState } from "herp-types";

/**
 * @file Former "edited by" avatar group (a pencil and the editors' avatars). Presence moved to the
 * field's label line (`FieldPresence`, placed by `Field`, idea A agreed 2026-11-26), where "changed
 * by" is a dot on the person's avatar, so this renders nothing; widgets drop it in a later sweep.
 */

type Props = {
    editors?: IFormFieldState["edits"];
}

/** @deprecated Presence is drawn by `Field` (FieldPresence); remove from the widgets in the sweep. */
export default function FieldEditedUsers (_props: Props) {
    return null;
}
