import type { IUser, IValues } from "herp-types";
import { RECORD_META_FIELDS } from "herp-types";
import { useAtomValue } from "jotai";
import format from "date-fns/format";
import { Text } from "herp-ui";
import { useT } from "../translation/Translation";
import HtmlComment from "../../utils/HtmlComment";
import { displayStateAtom } from "../displays/DisplayContext";
import useContentById from "../../utils/useContentById";
import { useDateTimeFormat } from "../../utils/dateFormats";
import styles from "./LayoutRecordInfo.module.css";

/**
 * @file The `recordInfo` layout element: who created and who last updated the record the surrounding
 * Display renders, as two short muted lines ("Updated at <date> · <user>", "Created at <date> · <user>")
 * read from its system fields (herp-types `RECORD_META_FIELDS`: value keys and the translated field
 * labels). Entity-agnostic.
 */

/** A user reference as stored on a record: a hid, or the populated user. */
type UserRef = string | Pick<IUser, "_hid" | "realName" | "username"> | undefined;

function useUserName(ref: unknown): string {
    const populated = typeof ref === "object" && ref !== null ? (ref as Exclude<UserRef, string | undefined>) : undefined;
    const hid = typeof ref === "string" ? ref : undefined;
    const { data: user } = useContentById<IUser>(hid, undefined, { staleTime: 1000 * 60 * 5, retry: false });
    const resolved = populated ?? user;
    return resolved?.realName || resolved?.username || "";
}

function toDate(value: unknown): Date | undefined {
    if (typeof value !== "string" && !(value instanceof Date)) return undefined;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
}

function InfoLine({ label, date, user, dateTimeFormat }: { label: string; date: Date; user: string; dateTimeFormat: string }) {
    const t = useT();
    return (
        <Text variant="caption" color="muted" component="p" className={styles.line}>
            {t(label)} {format(date, dateTimeFormat)}{user ? ` · ${user}` : ""}
        </Text>
    );
}

export default function LayoutRecordInfo({ title }: { title?: string }) {
    const { values } = useAtomValue(displayStateAtom);
    const record = (values ?? {}) as IValues;
    const dateTimeFormat = useDateTimeFormat();
    const { createdAt: createdAtField, createdBy: createdByField, updatedAt: updatedAtField, updatedBy: updatedByField } = RECORD_META_FIELDS;
    const updatedBy = useUserName(record[updatedByField.name]);
    const createdBy = useUserName(record[createdByField.name]);
    const updatedAt = toDate(record[updatedAtField.name]);
    const createdAt = toDate(record[createdAtField.name]);

    if (!updatedAt && !createdAt) return null;

    return (
        <div className={styles.root}>
            <HtmlComment text="ELEMENT: LayoutRecordInfo" />
            {title && <Text variant="label" color="muted" component="p">{title}</Text>}
            {updatedAt && <InfoLine label={updatedAtField.label} date={updatedAt} user={updatedBy} dateTimeFormat={dateTimeFormat} />}
            {createdAt && <InfoLine label={createdAtField.label} date={createdAt} user={createdBy} dateTimeFormat={dateTimeFormat} />}
        </div>
    );
}
