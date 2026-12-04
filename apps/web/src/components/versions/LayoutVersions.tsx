import type { IValues } from "herp-types";
import { Icon, Stack, Text, Tooltip } from "herp-ui";
import { useMemo } from "react";
import { useAtomValue } from "jotai";
// herp-ui IconButton has no download link yet, so this one stays MUI for now.
import { IconButton } from "@mui/material";
import T, { useT } from "../translation/Translation";
import useConfiguration from "../../utils/useConfiguration";
import { getHid } from "../../utils/helper";
import { useDisplayTimeZone } from "../../utils/displayTimeZone";
import { localeTimestamp } from "../../utils/relativeTime";
import { displayStateAtom } from "../displays/DisplayContext";
import { assetVersionBlobUrl } from "../assets/assetUtils";
import u from "../../ui/layout/utils.module.css";
import styles from "./LayoutVersions.module.css";

/**
 * @file The `versions` layout element: the version list of the record a display shows, with the
 * time of each version in the display zone and a download per version for records with a file.
 */

interface IVersionRow extends IValues {
    _hid: string;
    parent: string;
    action: "create" | "update" | "delete";
    createdAt: string;
    createdBy?: { realName?: string; username?: string } | string;
}

/** Best-effort author label from a populated user record (or a bare hid). */
function authorName(createdBy: IVersionRow["createdBy"]): string {
    if (!createdBy || typeof createdBy === "string") return "";
    return createdBy.realName || createdBy.username || "";
}

/**
 * `versions` layout element: version history of the record the surrounding
 * Display is rendering (hid from the display data context). Entity-agnostic.
 * When the record carries a `blob` (assets), each version row offers a download
 * of that version's file bytes. The time of a version shows in the display zone.
 */
export default function LayoutVersions({ title }: { title?: string }) {
    const t = useT();
    const zone = useDisplayTimeZone();
    const { values } = useAtomValue(displayStateAtom);
    const record = values as IValues;
    const hid = getHid(record);
    const hasBlob = !!record?.blob;

    const path = useMemo(() => {
        if (!hid) return undefined;
        const filter = encodeURIComponent(JSON.stringify({ fields: { parent: { $eq: hid } } }));
        return `/versions?filter=${filter}`;
    }, [hid]);

    const { data } = useConfiguration<{ data: IVersionRow[]; length: number }>(path, { staleTime: 1000 * 30 });
    const rows = data?.data ?? [];

    if (!hid) return null;

    return (
        <Stack spacing={0.5}>
            <Text variant="subtitle2">{title || <T>Versions</T>}</Text>
            {rows.length === 0 && (
                <Text variant="caption" color="muted"><T>No versions yet</T></Text>
            )}
            {rows.map((version) => {
                const author = authorName(version.createdBy);
                const when = version.createdAt ? localeTimestamp(version.createdAt, zone) : "";
                const canDownload = hasBlob && version.action !== "delete";
                return (
                    <Stack key={getHid(version)} direction="row" alignItems="center" spacing={1}>
                        <Icon name="history" size="md" className={styles.icon} />
                        <div className={`${u.grow} ${u.minW0}`}>
                            <Text className={u.block} variant="caption" noWrap>
                                {when}{author ? ` · ${author}` : ""}
                            </Text>
                            <Text variant="caption" color="muted">{version.action}</Text>
                        </div>
                        {canDownload && (
                            <Tooltip title={t("Download this version")}>
                                <IconButton
                                    size="small"
                                    component="a"
                                    href={assetVersionBlobUrl(hid, getHid(version))}
                                    download
                                >
                                    <Icon name="download" size="md" />
                                </IconButton>
                            </Tooltip>
                        )}
                    </Stack>
                );
            })}
        </Stack>
    );
}
