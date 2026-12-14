import type { IFormFieldState } from "herp-types";

/**
 * @file Former wrapper that drew the "edited by" avatars of a field. Presence moved to the field's
 * label line (`FieldPresence`, placed by `Field`, idea A agreed 2026-11-26), where "changed by" is a
 * dot on the person's avatar; the wrapper only keeps its block box until the widgets drop it.
 */

type Props = {
    editors?: IFormFieldState["edits"];
    children: React.ReactNode;
}

/** @deprecated Presence is drawn by `Field` (FieldPresence); remove from the widgets in the sweep. */
export default function FieldEditedUsersDefaultWrapper (props: Props) {
    return <div>{props.children}</div>;
}
