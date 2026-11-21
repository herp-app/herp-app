import type { IAppNodeEndpoint } from "herp-types";
import { Box, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import { useT } from "../../../../../components/translation/Translation";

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
            <Typography variant="subtitle2" gutterBottom>{t("Following workflow nodes")}</Typography>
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
