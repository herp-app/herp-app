import type { IAppManifestSidecar } from "herp-types";
import { Box, Chip, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import { useT } from "../../../../../components/translation/Translation";
import { sidecarRuns } from "../../shared/appSidecars";

/**
 * @file The section of the install review with the sidecars of the app: one table row per
 * sidecar with its image, whether it is required and whether it runs. For an app herp does not
 * run, the section only says that no sidecar is started.
 */

export default function ReviewSidecars({ sidecars, sidecarChoice, managed }: {
    sidecars: Array<IAppManifestSidecar>;
    /** The choice of optional sidecars the install or update applies. Without it an optional sidecar shows its default. */
    sidecarChoice?: Record<string, boolean>;
    /** Whether herp runs the app. Only then are its sidecars started. */
    managed: boolean;
}) {
    const t = useT();
    if (sidecars.length === 0) {
        return null;
    }
    if (!managed) {
        return (
            <Box>
                <Typography variant="subtitle2" gutterBottom>{t("Following sidecars")}</Typography>
                <Typography variant="body2" color="text.secondary">
                    {t("herp does not run this app, so it starts none of its sidecars.")}
                </Typography>
            </Box>
        );
    }
    return (
        <Stack spacing={1}>
            <Typography variant="subtitle2">{t("Following sidecars")}</Typography>
            <Typography variant="caption" color="text.secondary">
                {t("Helper containers herp runs next to the app, in a network only the app reaches. You can switch an optional one on or off later on the app page.")}
            </Typography>
            <TableContainer>
                <Table size="small">
                    <TableHead>
                        <TableRow>
                            <TableCell>{t("Sidecar")}</TableCell>
                            <TableCell>{t("Image")}</TableCell>
                            <TableCell>{t("Needed")}</TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {sidecars.map((sidecar) => {
                            const optional = sidecar.required === false;
                            return (
                                <TableRow key={sidecar.name} hover>
                                    <TableCell>
                                        <Typography variant="body2">{sidecar.label}</Typography>
                                        {sidecar.description && (
                                            <Typography variant="caption" color="text.secondary">{sidecar.description}</Typography>
                                        )}
                                    </TableCell>
                                    <TableCell>
                                        <Typography variant="caption">{sidecar.image}</Typography>
                                    </TableCell>
                                    <TableCell>
                                        <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                                            <Chip
                                                size="small"
                                                color={optional ? "default" : "warning"}
                                                label={optional ? t("Optional") : t("Required")}
                                            />
                                            {sidecarChoice !== undefined && (
                                                <Chip
                                                    size="small"
                                                    variant="outlined"
                                                    color={sidecarRuns(sidecar, sidecarChoice) ? "success" : "default"}
                                                    label={sidecarRuns(sidecar, sidecarChoice) ? t("Runs") : t("Does not run")}
                                                />
                                            )}
                                            {sidecarChoice === undefined && optional && (
                                                <Chip
                                                    size="small"
                                                    variant="outlined"
                                                    label={sidecar.enabledByDefault === true ? t("On by default") : t("Off by default")}
                                                />
                                            )}
                                        </Stack>
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
            </TableContainer>
        </Stack>
    );
}
