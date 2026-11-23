import type { IApp } from "herp-types";
import { Alert } from "herp-ui";
import { useCallback, useState } from "react";
import { Box, Card, CardContent, CardHeader } from "@mui/material";
import T, { useT } from "../../../../../components/translation/Translation";
import { getHid } from "../../../../../utils/helper";
import LifecycleContainer from "./LifecycleContainer";
import LifecyclePublicApi from "./LifecyclePublicApi";
import LifecycleReapply from "./LifecycleReapply";
import LifecycleUninstall from "./LifecycleUninstall";
import outer from "../../../../../ui/spacing/outerSpacing.module.css";

/**
 * @file The lifecycle card on the page of an app: the container the core runs (state, ports,
 * sidecars, start, stop, restart, redeploy), the public api, the repair of the delivered
 * configuration, and uninstall or removal. This file puts the parts together and shows their
 * messages.
 */

/**
 * Everything that acts on the app as a whole, in one card. These are rare actions. Each one
 * explains itself in a tooltip and, where it destroys something, in its confirm dialog.
 *
 * An app the core does not run has no container part. Repair and removal exist for every app.
 */
export default function AppManageLifecycle({ app, onChanged }: { app: IApp; onChanged: () => void }) {
    const t = useT();
    /** The reason of the last action that failed, from any part of the card. */
    const [error, setError] = useState<string>();
    const [reapplied, setReapplied] = useState(false);
    const [removed, setRemoved] = useState(false);
    const markRemoved = useCallback(() => setRemoved(true), []);

    return (
        <Card>
            <CardHeader
                title={<T>Lifecycle</T>}
                titleTypographyProps={{ variant: "h4", component: "h2" }}
            />
            <CardContent>
                {error && <Alert severity="error" className={outer.mb2}>{error}</Alert>}
                {reapplied && <Alert severity="success" className={outer.mb2}>{t("The delivered configuration was re-applied.")}</Alert>}
                {removed && <Alert severity="success" className={outer.mb2}>{t("The app was removed from the list.")}</Alert>}

                {app.managed && <LifecycleContainer app={app} onChanged={onChanged} onError={setError} />}

                {app.installed && app.publicApiPrefix && <LifecyclePublicApi app={app} onChanged={onChanged} />}

                <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                    {app.installed && <LifecycleReapply appId={getHid(app._hid)} onError={setError} onReapplied={setReapplied} />}
                    <LifecycleUninstall app={app} removed={removed} onChanged={onChanged} onError={setError} onRemoved={markRemoved} />
                </Box>
            </CardContent>
        </Card>
    );
}
