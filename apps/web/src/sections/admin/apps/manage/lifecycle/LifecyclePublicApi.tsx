import type { IApp } from "herp-types";
import { Button } from "herp-ui";
import { useCallback, useState } from "react";
import { Box, Divider, Tooltip, Typography } from "@mui/material";
import PublicIcon from "@mui/icons-material/Public";
import T, { useT } from "../../../../../components/translation/Translation";
import AppManagePublicApi from "./AppManagePublicApi";

/**
 * @file The public api row of the lifecycle card: the prefix under which herp Cloud reaches the
 * app, and a button that opens the dialog to change it. The card shows the row only for an app
 * that has a prefix. An app gets its prefix in the install or update review.
 */

export default function LifecyclePublicApi({ app, onChanged }: {
    app: IApp;
    /** Loads the app record again, so the row shows the new prefix. */
    onChanged: () => void;
}) {
    const t = useT();
    const [dialogOpen, setDialogOpen] = useState(false);
    const closeDialog = useCallback(() => setDialogOpen(false), []);

    return (
        <>
            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 2 }}>
                <Box>
                    <Typography variant="body2" color="text.secondary"><T>Public API</T></Typography>
                    <Typography variant="body2">/{app.publicApiPrefix}</Typography>
                </Box>
                <Tooltip title={<T>herp Cloud reaches this app's api under this prefix. Move it to another one, or take the public api away.</T>}>
                    <span>
                        <Button
                            variant="outlined"
                            size="small"
                            startIcon={<PublicIcon />}
                            onClick={() => setDialogOpen(true)}
                        >
                            {t("Change public API")}
                        </Button>
                    </span>
                </Tooltip>
            </Box>
            <AppManagePublicApi app={app} open={dialogOpen} onClose={closeDialog} onChanged={onChanged} />
            <Divider sx={{ my: 2 }} />
        </>
    );
}
