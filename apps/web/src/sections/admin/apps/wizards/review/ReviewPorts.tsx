import type { IAppIngressPort } from "herp-types";
import { Box, Chip, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import { useT } from "../../../../../components/translation/Translation";

/**
 * @file The section of the install review with the ports the app wants reachable from outside.
 * The install opens none of them. The operator maps them later on the page of the app.
 */

export default function ReviewPorts({ ingress }: { ingress: Array<IAppIngressPort> }) {
    const t = useT();
    if (ingress.length === 0) {
        return null;
    }
    return (
        <Box>
            <Typography variant="subtitle2" gutterBottom>{t("Following ports it wants reachable")}</Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1 }}>
                {t("Asking, not taking: nothing is opened by installing. Decide per port under Ports on this app's page.")}
            </Typography>
            <TableContainer>
                <Table size="small">
                    <TableHead>
                        <TableRow>
                            <TableCell>{t("Port")}</TableCell>
                            <TableCell>{t("Purpose")}</TableCell>
                            <TableCell>{t("Needed")}</TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {ingress.map((entry, index) => (
                            <TableRow key={index} hover>
                                <TableCell>
                                    <Chip size="small" variant="outlined" label={`${entry.port}/${entry.protocol ?? "tcp"}`} />
                                </TableCell>
                                <TableCell>
                                    <Typography variant="body2">{entry.label}</Typography>
                                    {entry.description && (
                                        <Typography variant="caption" color="text.secondary">{entry.description}</Typography>
                                    )}
                                </TableCell>
                                <TableCell>
                                    <Chip
                                        size="small"
                                        color={entry.required === false ? "default" : "warning"}
                                        label={entry.required === false ? t("Optional") : t("Required")}
                                    />
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </TableContainer>
        </Box>
    );
}
