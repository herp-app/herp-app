import type { IFormFieldState } from "herp-types";
import { Avatar, Badge, Tooltip } from "herp-ui";
import { useAtomValue } from "jotai";
import { useMemo } from "react";
import { showOnlyHumanUsersAtom } from "../../../app/AppContext";
import { getHid } from "../../../utils/helper";
import { assetPreviewUrl } from "../../assets/assetUtils";
import { useT } from "../../translation/Translation";
import { useFormCollaborationId, useFormCollaborators, useFormPresence, useFormUser } from "../formContext/FormContext";
import { presenceAccent, resolveFieldPresence, type FieldPresenceEntry } from "./presenceModel";
import styles from "./FieldPresence.module.css";

/**
 * @file Who else works on a form field (designer's idea A, agreed with Johannes 2026-11-26): small
 * avatars (20px) at the end of the field's label line, one per person, in the person's colour, with a
 * dot for "changed it" and a tooltip naming both. `Field` places them and rings the field of a person
 * in it (herp-ui FieldHighlight). Inside a left label (a `<label>`) they are hover-only and hidden from
 * assistive technology, so they neither join the input's name nor become a tab stop in a label.
 */

/** Most avatars shown; the rest fold into "+N". */
const MAX_SHOWN = 3;

/** The people beside a field: in it now (others only) and who changed it. */
export function useFieldPresence(focus: IFormFieldState["focus"] | undefined, edits: IFormFieldState["edits"] | undefined): FieldPresenceEntry[] {
    const presence = useFormPresence();
    const collaborators = useFormCollaborators();
    const collaborationId = useFormCollaborationId();
    const user = useFormUser();
    const onlyHumans = useAtomValue(showOnlyHumanUsersAtom);
    return useMemo(() => resolveFieldPresence({
        focus,
        edits,
        presence,
        collaborators,
        selfHid: getHid(user?._hid) ?? "",
        collaborating: !!collaborationId,
        onlyHumans,
    }), [focus, edits, presence, collaborators, user, collaborationId, onlyHumans]);
}

interface Props {
    people: ReadonlyArray<FieldPresenceEntry>;
    /** Rendered inside a `<label>`: hover-only, hidden from assistive technology. */
    inLabel?: boolean;
}

export default function FieldPresence({ people, inLabel = false }: Props) {
    const t = useT();
    if (people.length === 0) return null;
    const overflow = people.length > MAX_SHOWN ? people.length - (MAX_SHOWN - 1) : 0;
    const shown = overflow > 0 ? people.slice(0, MAX_SHOWN - 1) : people;

    return (
        <span className={styles.root} aria-hidden={inLabel ? true : undefined}>
            {shown.map(({ hid, user, here, changed }) => {
                const name = { "$name": user.realName };
                const title = [
                    here ? t("$name is in this field", name) : undefined,
                    changed ? t("$name changed this field", name) : undefined,
                ].filter(Boolean).join(" · ");
                const avatarHid = getHid(user.avatar);
                return (
                    <Tooltip key={hid} title={title}>
                        <span className={styles.trigger} tabIndex={inLabel ? undefined : 0}>
                            <Badge variant="dot" color="primary" invisible={!changed}>
                                <Avatar
                                    size="xsmall"
                                    color={presenceAccent(hid)}
                                    src={avatarHid ? assetPreviewUrl(avatarHid) : undefined}
                                    alt={user.realName}
                                >
                                    {user.realName[0]?.toUpperCase()}
                                </Avatar>
                            </Badge>
                        </span>
                    </Tooltip>
                );
            })}
            {overflow > 0 && <Avatar size="xsmall">{`+${overflow}`}</Avatar>}
        </span>
    );
}
