import type { IAppMigration } from "herp-types";
import { Text } from "herp-ui";
import { useState } from "react";
import { Box, Chip, Collapse, List, ListItem, ListItemButton } from "@mui/material";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { useT } from "../../../../../components/translation/Translation";
import { operationSummary } from "./reviewConfiguration";
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file The section of the install review with the migrations the app ships, as a tree: one node
 * per migration, which opens to its operations.
 */

/** One migration as a node that opens and closes: its label and the number of its operations. */
function MigrationNode({ migration }: { migration: IAppMigration }) {
    const [open, setOpen] = useState(false);
    const operations = migration.operations ?? [];

    return (
        <Box>
            <ListItemButton onClick={() => setOpen((value) => !value)} sx={{ px: 0, py: 0.25 }}>
                <ChevronRightIcon
                    fontSize="small"
                    sx={{ mr: 0.5, transform: open ? "rotate(90deg)" : "none", transition: "transform 0.2s" }}
                />
                <Text className={u.grow} variant="body2">{migration.label || migration.bundle}</Text>
                <Chip size="small" variant="outlined" label={operations.length} />
            </ListItemButton>
            <Collapse in={open}>
                <List dense disablePadding sx={{ pl: 4 }}>
                    {operations.map((operation, index) => (
                        <ListItem key={index} sx={{ display: "flex", gap: 1, py: 0.25, px: 0 }}>
                            <Chip size="small" variant="outlined" color="primary" label={operation.action} />
                            <Text variant="caption" color="muted">{operationSummary(operation)}</Text>
                        </ListItem>
                    ))}
                </List>
            </Collapse>
        </Box>
    );
}

export default function ReviewMigrations({ migrations }: { migrations: Array<IAppMigration> }) {
    const t = useT();
    if (migrations.length === 0) {
        return null;
    }
    return (
        <Box>
            <Text className={u.mb05} variant="subtitle2">{t("Following migrations")}</Text>
            <List dense disablePadding>
                {migrations.map((migration, index) => <MigrationNode key={index} migration={migration} />)}
            </List>
        </Box>
    );
}
