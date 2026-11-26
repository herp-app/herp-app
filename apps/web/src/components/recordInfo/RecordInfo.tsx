import type { IUser, IValues } from "herp-types";
import { RECORD_META_FIELDS } from "herp-types";
import { Text } from "herp-ui";
import { useT } from "../translation/Translation";
import useContentById from "../../utils/useContentById";
import { useDateTimeFormat } from "../../utils/dateFormats";
import { useDisplayTimeZone } from "../../utils/displayTimeZone";
import { formatTimestamp } from "../../utils/relativeTime";
import { isHidOrTempId } from "../../utils/helper";
import { QUIET_FORBIDDEN } from "../../utils/quietStatuses";
import styles from "./RecordInfo.module.css";

/**
 * @file Record info: who created and who last updated a record, as two short muted lines ("Updated
 * at <date> · <user>", "Created at <date> · <user>") read from its system fields (herp-types
 * `RECORD_META_FIELDS`: value keys and the translated field labels). Entity-agnostic. It is the
 * fixed footer of the sidebar rail: `useRecordInfo` tells whether a record has anything to show
 * (so the rail knows whether it has a footer), `RecordInfo` draws the lines. It reads the users
 * quietly, so a role that may not read users gets no 403 in the system log bar. The dates show in
 * the display zone.
 */

/** A user reference as stored on a record: a hid, or the populated user. */
type UserRef = string | Pick<IUser, "_hid" | "realName" | "username"> | undefined;

/** The created / updated facts of a record; a user is its stored reference. */
export type RecordInfoData = {
    updatedAt?: Date;
    updatedBy?: unknown;
    createdAt?: Date;
    createdBy?: unknown;
};

function toDate(value: unknown): Date | undefined {
    if (typeof value !== "string" && !(value instanceof Date)) return undefined;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
}

/** The record info of a record's values; `undefined` when it carries neither date. */
export function recordInfoOf(record: IValues | undefined): RecordInfoData | undefined {
    if (!record) return undefined;
    const { createdAt, createdBy, updatedAt, updatedBy } = RECORD_META_FIELDS;
    const info: RecordInfoData = {
        updatedAt: toDate(record[updatedAt.name]),
        updatedBy: record[updatedBy.name],
        createdAt: toDate(record[createdAt.name]),
        createdBy: record[createdBy.name],
    };
    return info.updatedAt || info.createdAt ? info : undefined;
}

/**
 * The record info of the record with `recordHid`, loaded through the record's own query (shared
 * with the page that shows it); `undefined` without a record, while loading, when the record may
 * not be read and when it carries no dates. An update of the record reloads the query through the
 * app's live refresh (`useLiveQueryRefresh`), so this hook needs no listener of its own.
 */
export function useRecordInfo(recordHid: string | undefined): RecordInfoData | undefined {
    const hid = recordHid && isHidOrTempId(recordHid) ? recordHid : undefined;
    const { data } = useContentById<IValues>(hid, undefined, { retry: false });
    return hid ? recordInfoOf(data) : undefined;
}

function useUserName(ref: unknown): string {
    const populated = typeof ref === "object" && ref !== null ? (ref as Exclude<UserRef, string | undefined>) : undefined;
    const hid = typeof ref === "string" ? ref : undefined;
    // Quiet: a role that may not read users sees no name, and no 403 in the system log bar.
    const { data: user } = useContentById<IUser>(hid, undefined, { staleTime: 1000 * 60 * 5, retry: false, meta: QUIET_FORBIDDEN.meta });
    const resolved = populated ?? user;
    return resolved?.realName || resolved?.username || "";
}

function InfoLine({ label, date, user, dateTimeFormat, zone }: { label: string; date: Date; user: string; dateTimeFormat: string; zone: string }) {
    const t = useT();
    return (
        <Text variant="caption" color="muted" component="p" className={styles.line}>
            {t(label)} {formatTimestamp(date, zone, dateTimeFormat)}{user ? ` · ${user}` : ""}
        </Text>
    );
}

export default function RecordInfo({ info }: { info: RecordInfoData }) {
    const dateTimeFormat = useDateTimeFormat();
    const zone = useDisplayTimeZone();
    const updatedBy = useUserName(info.updatedBy);
    const createdBy = useUserName(info.createdBy);
    return (
        <>
            {info.updatedAt && <InfoLine label={RECORD_META_FIELDS.updatedAt.label} date={info.updatedAt} user={updatedBy} dateTimeFormat={dateTimeFormat} zone={zone} />}
            {info.createdAt && <InfoLine label={RECORD_META_FIELDS.createdAt.label} date={info.createdAt} user={createdBy} dateTimeFormat={dateTimeFormat} zone={zone} />}
        </>
    );
}
