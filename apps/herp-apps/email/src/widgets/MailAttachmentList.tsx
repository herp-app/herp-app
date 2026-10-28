import { useCallback, useMemo, useState } from "react";
import { Alert, Chip, CircularProgress, Stack } from "@mui/material";
import type { IDataContextState } from "herp-types";
import { useAppApi, useMergedDataContext, useOpenFile, useT, type DisplayWidgetProps } from "herp-widget";

/**
 * @file The `mailAttachmentList` display widget: a mail's attachments as chips
 * named after the files. The names come from the field, so a list of mails
 * costs nothing; a click asks the app for the mail's attachments on the mail
 * server and loads the one clicked into herp's file viewer — what the browser
 * can show is previewed, anything else downloaded. The fetched list belongs to
 * one mail: another mail in the same place starts the chips over.
 */

/** One attachment as the app lists it. */
interface IAttachment {
    index: number;
    filename: string;
    contentType: string;
    inline: boolean;
}

const APP = "email.herp.app";

/** The mail this field belongs to, and its tenant, from the display's data context. */
function hostMail(state: IDataContextState | undefined): { hid?: string; tenant?: string } {
    for (const key of ["contentValues", "contentId"]) {
        const values = state?.data?.[key]?.values as Record<string, unknown> | undefined;
        const hid = typeof values?._hid === "string" && values._hid.startsWith("Content__email__mail.") ? values._hid
            : typeof values?.contentId === "string" ? values.contentId : undefined;
        if (!hid) continue;
        const tenant = values?.tenant;
        const tenantHid = typeof tenant === "string" ? tenant
            : tenant && typeof tenant === "object" && typeof (tenant as { _hid?: unknown })._hid === "string" ? (tenant as { _hid: string })._hid : undefined;
        return { hid, tenant: tenantHid };
    }
    return {};
}

/** The server's reason in an error answer — a download asks for a blob, so its JSON comes as one too. */
async function errorOf(e: unknown): Promise<string | undefined> {
    let body = (e as { response?: { data?: unknown } })?.response?.data;
    if (body instanceof Blob) {
        try {
            body = JSON.parse(await body.text()) as unknown;
        } catch {
            body = undefined;
        }
    }
    return body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string" ? (body as { error: string }).error : undefined;
}

/** The chips of the mail in the data context; their state starts over for another mail. */
export default function MailAttachmentList(props: DisplayWidgetProps<string | null>) {
    const mail = hostMail(useMergedDataContext());
    return <AttachmentChips key={`${mail.hid ?? ""}|${mail.tenant ?? ""}`} value={props.value} mail={mail} />;
}

function AttachmentChips({ value, mail }: { value: string | null | undefined; mail: { hid?: string; tenant?: string } }) {
    const t = useT();
    const api = useAppApi(APP);
    const openFile = useOpenFile();
    const names = useMemo(() => (typeof value === "string" ? value.split(", ").filter((name) => name.length > 0) : []), [value]);
    const [listed, setListed] = useState<IAttachment[] | null>(null);
    const [fromList, setFromList] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const params = useMemo(() => (mail.tenant ? { tenant: mail.tenant } : {}), [mail.tenant]);

    const list = useCallback(async (): Promise<IAttachment[]> => {
        if (listed) return listed;
        const response = await api.get<{ attachments: IAttachment[] }>(`/mails/${mail.hid}/attachments`, { params });
        setListed(response.data.attachments);
        return response.data.attachments;
    }, [api, listed, mail.hid, params]);

    const show = useCallback(async (name: string, listedEntry?: IAttachment) => {
        setBusy(name);
        setError(null);
        try {
            const attachment = listedEntry ?? (await list()).find((entry) => !entry.inline && entry.filename === name);
            if (!attachment) {
                // A file name with ", " in it split into two chips: the server's list names them right.
                setFromList(true);
                return;
            }
            const response = await api.get<Blob>(`/mails/${mail.hid}/attachments/${attachment.index}`, { params, responseType: "blob" });
            openFile({ blob: response.data, filename: attachment.filename, contentType: attachment.contentType });
        } catch (e) {
            setError((await errorOf(e)) ?? t("The attachment could not be loaded from the mail server"));
        } finally {
            setBusy(null);
        }
    }, [api, list, mail.hid, openFile, params, t]);

    if (names.length === 0) return null;
    const chips: Array<{ name: string; entry?: IAttachment }> = fromList && listed
        ? listed.filter((entry) => !entry.inline).map((entry) => ({ name: entry.filename, entry }))
        : names.map((name) => ({ name }));

    return (
        <Stack spacing={1}>
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
                {chips.map((chip, position) => (
                    <Chip
                        key={`${position}:${chip.name}`}
                        label={chip.name}
                        size="small"
                        variant="outlined"
                        disabled={!mail.hid || busy !== null}
                        icon={busy === chip.name ? <CircularProgress size={14} /> : undefined}
                        onClick={() => { void show(chip.name, chip.entry); }}
                    />
                ))}
            </Stack>
            {error ? <Alert severity="warning">{error}</Alert> : null}
        </Stack>
    );
}
