import type { IAppNodeEndpoint } from "herp-types";
import { Text } from "herp-ui";
import { Box, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from "@mui/material";
import { useT } from "../../../../../components/translation/Translation";
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file The section of the install review with the workflow nodes the app offers.
 */

export default function ReviewWorkflowNodes({ nodes }: { nodes: Array<IAppNodeEndpoint> }) {
    const t = useT();
    if (nodes.length === 0) {
        return null;
    }
    return (
        <Box>
            <Text className={u.mb05} variant="subtitle2">{t("Following workflow nodes")}</Text>
            <TableContainer>
                <Table size="small">
                    <TableHead>
                        <TableRow>
                            <TableCell>{t("Node")}</TableCell>
                            <TableCell>{t("Description")}</TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {nodes.map((node, index) => (
                            <TableRow key={index} hover>
                                <TableCell>{node.label || node.path}</TableCell>
                                <TableCell>{node.description}</TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </TableContainer>
        </Box>
    );
}
