import type { IAppReviewData } from "herp-types";
import { Text } from "herp-ui";
import { Box, Chip, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from "@mui/material";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { useT } from "../../../../../components/translation/Translation";
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file A section of the install review with permissions: one table row per permission with its
 * type, its schema and its actions. Used for the permissions the app asks for itself, and under
 * another title for what it gives every user (the default user role).
 */

/**
 * The schema of a permission as chips. A schema is a hierarchy with `__` between its parts (like
 * `Content__shipping`). Each part is a chip, with a chevron between them.
 */
function SchemaChips({ schema }: { schema?: string }) {
    const parts = (schema ?? "").split("__").filter(Boolean);
    return (
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 0.5 }}>
            {parts.map((part, index) => (
                <Box key={index} sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                    {index > 0 && <ChevronRightIcon fontSize="small" sx={{ color: "text.disabled" }} />}
                    <Chip size="small" variant="outlined" label={part} />
                </Box>
            ))}
        </Box>
    );
}

export default function ReviewPermissions({ permissions, title, hint }: {
    permissions: NonNullable<IAppReviewData["permissions"]>;
    /** The translated title of the section. Without one it is the permissions of the app itself. */
    title?: string;
    /** A translated line below the title that says what the permissions are for. */
    hint?: string;
}) {
    const t = useT();
    if (permissions.length === 0) {
        return null;
    }
    return (
        <Box>
            <Text className={u.mb05} variant="subtitle2">{title ?? t("Following permissions")}</Text>
            {hint && <Text className={u.mb1} variant="caption" color="muted" component="div">{hint}</Text>}
            <TableContainer>
                <Table size="small">
                    <TableHead>
                        <TableRow>
                            <TableCell>{t("Type")}</TableCell>
                            <TableCell>{t("Schema")}</TableCell>
                            <TableCell>{t("Actions")}</TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {permissions.map((rawPermission, index) => {
                            // The type of a permission here only has the index signature of
                            // IValues, so its fields read as unknown. They are narrowed here.
                            const permission = rawPermission as { type?: string; schema?: string; actions?: Array<string> };
                            return (
                                <TableRow key={index} hover>
                                    <TableCell>
                                        <Chip size="small" color={permission.type === "allow" ? "success" : "error"} label={permission.type} />
                                    </TableCell>
                                    <TableCell><SchemaChips schema={permission.schema} /></TableCell>
                                    <TableCell>
                                        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
                                            {(permission.actions ?? []).map((action) => (
                                                <Chip key={action} size="small" variant="outlined" label={action} />
                                            ))}
                                        </Box>
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
            </TableContainer>
        </Box>
    );
}
