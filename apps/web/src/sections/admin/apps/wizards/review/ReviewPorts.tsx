import type { IAppIngressPort } from "herp-types";
import { Text } from "herp-ui";
import { Box, Chip, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from "@mui/material";
import { useT } from "../../../../../components/translation/Translation";
import u from "../../../../../ui/layout/utils.module.css";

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
            <Text className={u.mb05} variant="subtitle2">{t("Following ports it wants reachable")}</Text>
            <Text className={`${u.block} ${u.mb1}`} variant="caption" color="muted">
                {t("Asking, not taking: nothing is opened by installing. Decide per port under Ports on this app's page.")}
            </Text>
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
                                    <Text variant="body2">{entry.label}</Text>
                                    {entry.description && (
                                        <Text variant="caption" color="muted">{entry.description}</Text>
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
