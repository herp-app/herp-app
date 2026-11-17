import type { IListResponse, IQuery } from "herp-types";
import { Button, Chip, Text } from "herp-ui";
import Axios from "axios";
import { useAtomValue, useSetAtom } from "jotai";
import { useMemo, useState } from "react";
import Config from "../../../Config";
import { useT } from "../../translation/Translation";
import { useSystemLogMessage } from "../../systemLogMessages/SystemLogMessagesContext";
import { randomId } from "../../systemLogMessages/utils";
import ViewBulkActions from "../../bulkOperations/ViewBulkActions";
import { clearViewSelectionAtom, setViewSelectionAtom, viewDataAtom, viewEffectiveQueryAtom, viewRequestPathAtom } from "../ViewContext";
import { useViewSelection } from "./useViewSelection";
import { getHid } from "../../../utils/helper";
import styles from "./ViewSelectionBar.module.css";

/**
 * @file Selection bar of a view in selection mode: the selected count and limits, select page or more,
 * clear, and the bulk actions. herp-ui: a primary Chip for the count, the limits in caption (warning
 * colour at the limit), small text Buttons.
 */

/** Query-string parameters of the `…/hids` endpoint for the view's live query. */
export function hidsQueryParams(query: IQuery, limit: number): Record<string, string | number> {
    const params: Record<string, string | number> = { limit };
    if (query.filter) params.filter = JSON.stringify(query.filter);
    if (query.sort) params.sort = JSON.stringify(query.sort);
    if (query.q) params.q = query.q;
    return params;
}

/**
 * Status row of a multi selection, rendered above the filter bar: how many
 * entries are selected, select the current page, extend to every entry the
 * current filter matches ("Select N more"), clear — and the bulk-operations
 * dropdown for a user-started selection.
 */
export default function ViewSelectionBar() {
    const t = useT();
    const { addMessage } = useSystemLogMessage();
    const { selected, multiple, min, max, limitReached, host } = useViewSelection();
    const data = useAtomValue(viewDataAtom);
    const requestPath = useAtomValue(viewRequestPathAtom);
    const effectiveQuery = useAtomValue(viewEffectiveQueryAtom);
    const setSelection = useSetAtom(setViewSelectionAtom);
    const clearSelection = useSetAtom(clearViewSelectionAtom);
    const [loadingAll, setLoadingAll] = useState(false);

    const pageHids = useMemo(() => (data?.data ?? []).map(item => getHid(item._hid)), [data]);
    const pageSelected = pageHids.length > 0 && pageHids.every(hid => selected.includes(hid));
    const total = data?.length ?? 0;
    // Only content lists have a `…/hids` sibling endpoint.
    const canSelectAll = !!requestPath && requestPath.startsWith("content/");
    const remaining = Math.max(0, (max ? Math.min(total, max) : total) - selected.length);

    if (!multiple) {
        return null;
    }

    const selectPage = () => {
        setSelection([...selected, ...pageHids]);
    };

    const selectAll = async () => {
        if (!requestPath) return;
        setLoadingAll(true);
        try {
            const response = await Axios.get<IListResponse<string>>(`${Config.backend_uri}/${requestPath}/hids`, {
                params: hidsQueryParams(effectiveQuery, max ?? 5000),
            });
            setSelection([...selected, ...response.data.data]);
        } catch (e) {
            addMessage({
                id: randomId(),
                message: Axios.isAxiosError(e) ? ((e.response?.data as { message?: string })?.message ?? e.message) : String(e),
                category: "data",
                variant: "error",
                readableOnUi: true,
                source: "client",
                timestamp: new Date().toISOString(),
            });
        } finally {
            setLoadingAll(false);
        }
    };

    return <div className={styles.root}>
        <Chip color="primary" label={t("$count selected", { "$count": selected.length })} />
        {(min || max) && <Text variant="caption" color={limitReached ? "warning" : "muted"}>
            {min && max ? t("$min to $max entries", { "$min": min, "$max": max })
                : min ? t("at least $min entries", { "$min": min })
                : t("at most $max entries", { "$max": max })}
        </Text>}

        {!pageSelected && !limitReached && pageHids.length > 0 && <Button size="small" onClick={selectPage}>
            {t("Select all on this page")}
        </Button>}
        {canSelectAll && remaining > 0 && pageSelected && !limitReached && <Button size="small" loading={loadingAll} onClick={selectAll}>
            {t("Select $count more", { "$count": remaining })}
        </Button>}
        {selected.length > 0 && <Button size="small" color="inherit" onClick={() => clearSelection()}>
            {t("Clear")}
        </Button>}

        <div className={styles.spacer} />

        {!host && <ViewBulkActions />}
    </div>;
}
