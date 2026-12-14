import type { IFormFieldState } from "herp-types";

/**
 * @file Former presence avatars inside an input's end adornment. Presence moved to the field's label
 * line (`FieldPresence`, placed by `Field`, idea A agreed 2026-11-26), so this renders nothing; the
 * input widgets still mount it and drop it in a later sweep.
 */

type Props = {
    focusing?: IFormFieldState["focus"];
}

/** @deprecated Presence is drawn by `Field` (FieldPresence); remove from the widgets in the sweep. */
export default function FieldFocusingUsers (_props: Props) {
    return null;
}
