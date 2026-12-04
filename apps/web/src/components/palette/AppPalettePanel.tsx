import React, { Suspense, useCallback, useMemo, useState } from "react";
import { Alert, Skeleton } from "herp-ui";
import type { IAppPaletteEntry } from "herp-types";
import type { PalettePanelProps, PalettePanelVia } from "herp-widget";
import { appFetch } from "herp-widget/runtime";
import { useT } from "../translation/Translation";
import { AppWidgetBoundary } from "../fields/appWidgets/AppWidgetBoundary";
import { loadAppWidgetModule, type LoadedAppWidget } from "../fields/appWidgets/loadAppWidgetModule";
import { writeResume } from "./paletteResume";
import type { PalettePanelHost } from "./types";

/**
 * @file The panel of an app's palette entry inside the search palette: it loads the panel bundle
 * from the entry's url with the loader of the app widgets, and renders it with the contract of
 * `PalettePanelProps` (herp-widget): the typed question, how and when the entry was chosen (`via`,
 * `openedAt`), whether it can be seen, a fetch bound to
 * the entry's app, and the host's signals "something new", "close" and "hide". `setResume` keeps the
 * panel's row "Continue: …" for the browser tab under the entry's id. A bundle that cannot be
 * loaded, or a panel that fails while rendering, leaves a message in its place.
 */

type Loader = <P>(url: string, exportName?: string) => Promise<LoadedAppWidget<P>>;

interface Props extends PalettePanelHost {
    entry: IAppPaletteEntry;
    /** The text typed in the palette when the entry was chosen. */
    question: string;
    /** How the entry was chosen: from a normal search, by its command, or by the row "Continue". */
    via: PalettePanelVia;
    /** The bundle loader; the shared one of the app widgets unless a spec passes its own. */
    loader?: Loader;
}

/** Renders nothing: stands in for a panel whose bundle could not be loaded. */
function NoPanel() {
    return null;
}

export default function AppPalettePanel({ entry, question, via, openedAt, visible, notify, close, hide, loader = loadAppWidgetModule }: Props) {
    const t = useT();
    // Keyed by url, so a failure for an earlier bundle never shows for this one.
    const [failedUrl, setFailedUrl] = useState<string | null>(null);

    const fetchFromApp = useCallback(
        (path: string, init?: RequestInit) => appFetch(entry.appName, path, init),
        [entry.appName],
    );

    const setResume = useCallback((label: string | null) => writeResume(entry.id, label), [entry.id]);

    const Panel = useMemo(() => React.lazy(() => loader<PalettePanelProps>(entry.url, entry.export ?? "default")
        .then((loaded) => ({ default: loaded.Component }))
        .catch((error: unknown) => {
            console.error(`[AppPalettePanel] the panel bundle ${entry.url} could not be loaded`, error);
            setFailedUrl(entry.url);
            return { default: NoPanel };
        })), [entry.url, entry.export, loader]);

    if (failedUrl === entry.url) {
        return <Alert severity="warning" variant="outlined">{t("The panel of this app could not be loaded.")}</Alert>;
    }

    return (
        <AppWidgetBoundary
            resetKey={entry.url}
            fallback={<Alert severity="warning" variant="outlined">{t("The panel of this app failed.")}</Alert>}
        >
            <Suspense fallback={<Skeleton variant="text" />}>
                <Panel question={question} via={via} openedAt={openedAt} visible={visible} appFetch={fetchFromApp} notify={notify} close={close} hide={hide} setResume={setResume} />
            </Suspense>
        </AppWidgetBoundary>
    );
}
