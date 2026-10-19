import type { IDisplay, IEntity } from "herp-types";
import { useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Box, CircularProgress } from "@mui/material";
import { DataContextProvider } from "../../app/dataContext/DataContext";
import { HostContextPublisher } from "../../app/dataContext/HostContextPublisher";
import Display from "../../components/displays/Display";
import RecordContextPublisher from "../../components/records/RecordContextPublisher";
import T, { useT } from "../../components/translation/Translation";
import useConfiguration from "../../utils/useConfiguration";
import useContentById from "../../utils/useContentById";
import { contentEntityRef, resolveDefaultDisplayHid } from "../../utils/resolveDefaultDisplayHid";

/**
 * @file Mobile display screen: one record read-only through its display (default display when
 * none is given), with the record published into its own data context like the record modal.
 */

type Props = {
    contentHid: string;
    /** The display to render; the entity's default display (else its first one) when omitted. */
    displayHid?: string;
    /** The screen has settled (rendered or failed) — with the title to show natively. */
    onLoaded: (title?: string) => void;
};

/**
 * One record through a display, read-only. Built like the record modal, not like the display
 * section: there is no tab scope on mobile, so the record's id and values are published into the
 * screen's own data context (`contentId`, `contentValues`) — view base filters such as
 * `{{context(contentId:/contentId)}}` and timelines resolve against them as on the display page.
 */
export default function DisplayScreen({ contentHid, displayHid, onLoaded }: Props) {
    const t = useT();
    const queryClient = useQueryClient();
    const ref = useMemo(() => contentEntityRef(contentHid), [contentHid]);
    const { data: entity, error: entityError } = useConfiguration<IEntity>(ref ? `/entities/${ref.bundle}/${ref.entityName}` : undefined);

    // Without an explicit display: the entity's default, else its first registered display.
    const { data: resolvedDisplayHid, isFetched: displayResolved } = useQuery<string | null>({
        queryKey: ["mobile/defaultDisplay", contentHid],
        queryFn: async () => (await resolveDefaultDisplayHid(entity, queryClient)) ?? null,
        enabled: !displayHid && Boolean(entity),
        staleTime: Infinity,
    });
    const effectiveDisplayHid = displayHid ?? resolvedDisplayHid ?? undefined;

    const { data: display, error: displayError } = useConfiguration<IDisplay>(effectiveDisplayHid ? `/displays/${effectiveDisplayHid}` : undefined);
    const { data: values, error: valuesError } = useContentById(ref ? contentHid : undefined);

    const noDisplay = !displayHid && displayResolved && !resolvedDisplayHid;
    // An error only fails the screen while its data is missing: a failed background refetch (resume
    // with a stale token, server restart) keeps the cached record and display on screen.
    const recordFailed = !ref || (!values && Boolean(valuesError));
    const displayFailed = !display && (Boolean(entityError) || Boolean(displayError));
    const failed = recordFailed || displayFailed || noDisplay;
    const ready = Boolean(display && values);
    const refreshFailed = ready && Boolean(valuesError || displayError);
    const title = entity ? t(entity.label) : undefined;

    const settled = failed || ready;
    useEffect(() => {
        if (settled) onLoaded(title);
    }, [settled, title, onLoaded]);

    return (
        <Box
            sx={{
                minHeight: "100dvh",
                boxSizing: "border-box",
                pt: "calc(16px + env(safe-area-inset-top))",
                pb: "calc(16px + env(safe-area-inset-bottom))",
                pl: "calc(16px + env(safe-area-inset-left))",
                pr: "calc(16px + env(safe-area-inset-right))",
            }}
        >
            {recordFailed && (
                <Alert severity="warning" variant="outlined"><T>The record could not be loaded.</T></Alert>
            )}
            {!recordFailed && displayFailed && (
                <Alert severity="warning" variant="outlined"><T>The display could not be loaded.</T></Alert>
            )}
            {!recordFailed && !displayFailed && noDisplay && (
                <Alert severity="info" variant="outlined"><T>This entity has no display.</T></Alert>
            )}
            {refreshFailed && (
                <Alert severity="warning" variant="outlined" sx={{ mb: 2 }}><T>The record could not be refreshed.</T></Alert>
            )}
            {!failed && !ready && <CircularProgress sx={{ display: "block", mx: "auto", mt: 6 }} />}
            {!failed && display && values && (
                <DataContextProvider contextName={`mobile-display-${contentHid}`} parent>
                    <RecordContextPublisher hid={contentHid} values={values} schema={display.entity.fields} />
                    <HostContextPublisher contextSchema={display.contextSchema} />
                    <Display
                        schema={display.entity.fields}
                        values={values}
                        layouts={display.layouts}
                        display={{ _hid: "", fieldDesign: display.defaultFieldDesign }}
                    />
                </DataContextProvider>
            )}
        </Box>
    );
}
