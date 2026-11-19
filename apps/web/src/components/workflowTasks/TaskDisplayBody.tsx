import type { IDisplay, IEntity } from "herp-types";
import { Alert, CircularProgress } from "herp-ui";
import { parseContentHid } from "herp-types";
import { useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DataContextProvider } from "../../app/dataContext/DataContext";
import { HostContextPublisher } from "../../app/dataContext/HostContextPublisher";
import Display from "../displays/Display";
import RecordContextPublisher from "../records/RecordContextPublisher";
import T, { useT } from "../translation/Translation";
import useConfiguration from "../../utils/useConfiguration";
import useContentById from "../../utils/useContentById";
import { resolveDefaultDisplayHid } from "../../utils/resolveDefaultDisplayHid";
import { QUIET_FORBIDDEN } from "../../utils/quietStatuses";
import placement from "../../ui/loadingIndicators/progressPlacement.module.css";
import outer from "../../ui/spacing/outerSpacing.module.css";

/**
 * @file One record read-only through a display, with the record published into its own data
 * context like the record modal. Shared by the mobile display screen and the `display` workflow
 * tasks (desktop task dialog, mobile task screen). Reads the record and the display through the
 * normal content/config routes, i.e. under the viewer's own read permissions.
 */

type Props = {
    /** Content hid of the record (`Content__<bundle>__<entity>.<id>`). */
    contentHid: string;
    /** The display to render; the entity's default display (else its first one) when omitted. */
    displayHid?: string;
    /** The body has settled (rendered or failed) — with the entity label as a title. */
    onSettled?: (title?: string) => void;
};

/**
 * A record through a display, read-only, without any frame of its own (the host adds padding,
 * header and buttons). There is no tab scope here, so the record's id and values are published
 * into the body's own data context (`contentId`, `contentValues`) — view base filters such as
 * `{{context(contentId:/contentId)}}` and timelines resolve against them as on the display page.
 * An error only fails the body while its data is missing: a failed background refetch (resume
 * with a stale token, server restart) keeps the cached record and display on screen.
 */
export default function TaskDisplayBody({ contentHid, displayHid, onSettled }: Props) {
    const t = useT();
    const queryClient = useQueryClient();
    // String() makes an id that is no string give no ref instead of an error.
    const ref = useMemo(() => parseContentHid(String(contentHid)), [contentHid]);
    // Quiet on 403: the body says in place that the display could not be loaded.
    const { data: entity, error: entityError } = useConfiguration<IEntity>(ref ? `/entities/${ref.bundle}/${ref.entity}` : undefined, QUIET_FORBIDDEN);

    // Without an explicit display: the entity's default, else its first registered display.
    const { data: resolvedDisplayHid, isFetched: displayResolved } = useQuery<string | null>({
        queryKey: ["recordDisplay/defaultDisplay", contentHid],
        queryFn: async () => (await resolveDefaultDisplayHid(entity, queryClient)) ?? null,
        enabled: !displayHid && Boolean(entity),
        staleTime: Infinity,
    });
    const effectiveDisplayHid = displayHid ?? resolvedDisplayHid ?? undefined;

    const { data: display, error: displayError } = useConfiguration<IDisplay>(effectiveDisplayHid ? `/displays/${effectiveDisplayHid}` : undefined);
    const { data: values, error: valuesError } = useContentById(ref ? contentHid : undefined);

    const noDisplay = !displayHid && displayResolved && !resolvedDisplayHid;
    const recordFailed = !ref || (!values && Boolean(valuesError));
    const displayFailed = !display && (Boolean(entityError) || Boolean(displayError));
    const failed = recordFailed || displayFailed || noDisplay;
    const ready = Boolean(display && values);
    const refreshFailed = ready && Boolean(valuesError || displayError);
    const title = entity ? t(entity.label) : undefined;

    const settled = failed || ready;
    useEffect(() => {
        if (settled) onSettled?.(title);
    }, [settled, title, onSettled]);

    return <>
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
            <Alert severity="warning" variant="outlined" className={outer.mb2}><T>The record could not be refreshed.</T></Alert>
        )}
        {!failed && !ready && <CircularProgress className={`${placement.centered} ${placement.spaceTop6}`} />}
        {!failed && display && values && (
            <DataContextProvider contextName={`record-display-${contentHid}`} parent>
                <RecordContextPublisher hid={contentHid} values={values} schema={display.entity.fields} />
                <HostContextPublisher contextSchema={display.contextSchema} />
                <Display
                    schema={display.entity.fields}
                    values={values}
                    layouts={display.layouts}
                    defaultLabelPlacement={display.defaultLabelPlacement}
                />
            </DataContextProvider>
        )}
    </>;
}
