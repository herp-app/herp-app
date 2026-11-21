import type { ConfigChangeKind } from "herp-types";
import { useState } from "react";
import { Box, Chip, Collapse, List, ListItem, ListItemButton, ListItemText, Typography } from "@mui/material";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { useT } from "../../../../../components/translation/Translation";
import useBundleDirectory from "../../../../../utils/useBundleDirectory";
import {
    type ChangeMap, type IConfigurationBundle, changeChipOf, changeSummary, configurationDetail, configurationLabel,
    dockDetail, kindOf, orderByChange, typeSummary,
} from "./reviewConfiguration";

/**
 * @file The section of the install review with the configuration the app delivers, as a tree: one
 * node per bundle, which opens to the objects of the bundle with their kind of change. The name of
 * a bundle the app does not ship comes from the bundle directory. An object of another party the app
 * only adds entries to (a dock) says so, with what is added.
 */

/**
 * One bundle as a node that opens and closes: its name, a summary and the number of objects.
 * It opens to the objects.
 *
 * The node starts open when some, but not all, of its objects are new or changed. On an update
 * these are the few objects the operator wants to see.
 */
function ConfigurationBundleNode({ bundle, changes, docked }: { bundle: IConfigurationBundle; changes: ChangeMap; docked: Set<string> }) {
    const t = useT();

    const kinds = bundle.configurations.map((configuration) => kindOf(changes, configuration));
    const known = kinds.filter((kind): kind is ConfigChangeKind => kind !== undefined);
    const changed = known.filter((kind) => kind !== "unchanged").length;
    // When every object is new or changed, it is a first install and the node stays closed.
    const [open, setOpen] = useState(changed > 0 && changed < bundle.configurations.length);

    const ordered = orderByChange(bundle.configurations, kinds);

    // A bundle the app only extends comes without its config, so its name is looked up in the
    // bundle directory. When the app ships the bundle itself, it carries its name.
    const { strictNameOf } = useBundleDirectory();
    const name = bundle.name ?? strictNameOf(bundle.hid) ?? bundle.hid;

    return (
        <Box>
            <ListItemButton onClick={() => setOpen((value) => !value)} sx={{ px: 0, py: 0.25 }}>
                <ChevronRightIcon
                    fontSize="small"
                    sx={{ mr: 0.5, transform: open ? "rotate(90deg)" : "none", transition: "transform 0.2s" }}
                />
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Typography variant="body2">{String(name)}</Typography>
                    <Typography variant="caption" color="text.secondary">
                        {known.length ? changeSummary(known, t) : typeSummary(bundle.configurations)}
                    </Typography>
                </Box>
                {!bundle.name && (
                    <Chip size="small" variant="outlined" color="warning" label={t("Existing bundle")} sx={{ mr: 1 }} />
                )}
                <Chip size="small" variant="outlined" label={bundle.configurations.length} />
            </ListItemButton>
            <Collapse in={open}>
                <List dense disablePadding sx={{ pl: 4 }}>
                    {ordered.map(({ configuration, kind, index }) => {
                        const label = configurationLabel(configuration);
                        // A dock belongs to another party: the app only adds entries to it.
                        const dock = docked.has(String(configuration._hid ?? ""));
                        const chip = kind ? changeChipOf(kind, dock) : undefined;
                        const unchanged = kind === "unchanged";
                        return (
                            <ListItem
                                key={index}
                                // An unchanged object is dimmed, not hidden. The operator also
                                // wants to see what the app leaves alone.
                                sx={{ py: 0.25, px: 0, opacity: unchanged ? 0.55 : 1 }}
                                secondaryAction={
                                    <Box sx={{ display: "flex", gap: 0.5 }}>
                                        {chip && (
                                            <Chip size="small" variant={chip.variant} color={chip.color} label={t(chip.label)} />
                                        )}
                                        <Chip size="small" variant="outlined" color="primary" label={configuration.type} />
                                    </Box>
                                }
                            >
                                <ListItemText
                                    primary={label}
                                    secondary={dock ? dockDetail(configuration, t) : configurationDetail(configuration, label)}
                                    primaryTypographyProps={{ variant: "body2" }}
                                    secondaryTypographyProps={{ variant: "caption" }}
                                />
                            </ListItem>
                        );
                    })}
                </List>
            </Collapse>
        </Box>
    );
}

export default function ReviewConfigurationTree({ bundles, changes, docked }: { bundles: Array<IConfigurationBundle>; changes: ChangeMap; docked: Set<string> }) {
    const t = useT();
    if (bundles.length === 0) {
        return null;
    }
    return (
        <Box>
            <Typography variant="subtitle2" gutterBottom>{t("Following configuration")}</Typography>
            {/* An app delivers its whole bundle every time. So the counts of the changes are
                shown first, they say how big the step is. */}
            {changes.size > 0 && (
                <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1 }}>
                    {changeSummary([...changes.values()], t)}
                </Typography>
            )}
            <List dense disablePadding>
                {bundles.map((bundle) => (
                    <ConfigurationBundleNode key={bundle.hid} bundle={bundle} changes={changes} docked={docked} />
                ))}
            </List>
        </Box>
    );
}
