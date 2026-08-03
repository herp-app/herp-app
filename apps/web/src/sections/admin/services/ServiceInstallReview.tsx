import type { IServiceInstallationData, IServiceReviewData, IServiceMigration, IMigrationOperation, IServiceNodeEndpoint, IValues, IBundle } from "herp-types";
import { useState } from "react";
import { Box, Chip, Collapse, List, ListItem, ListItemButton, ListItemText, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { useT } from "../../../components/translation/Translation";
import { getLabel, isValidHid } from "../../../utils/helper";
import useConfiguration from "../../../utils/useConfiguration";
import ServiceReleaseNotes from "./ServiceReleaseNotes";

/** Compact identifier for a migration operation — the entity/field/key it touches. */
const operationSummary = (operation: IMigrationOperation): string => {
    const params = operation.params as Record<string, unknown>;
    return [params.entity, params.name ?? params.field, params.key]
        .filter(Boolean)
        .map(String)
        .join(" · ");
};

/** One migration as a collapsible node: label + operation count, expands to its operations. */
function MigrationNode({ migration }: { migration: IServiceMigration }) {
    const [open, setOpen] = useState(false);
    const operations = migration.operations ?? [];

    return (
        <Box>
            <ListItemButton onClick={() => setOpen((value) => !value)} sx={{ px: 0, py: 0.25 }}>
                <ChevronRightIcon
                    fontSize="small"
                    sx={{ mr: 0.5, transform: open ? "rotate(90deg)" : "none", transition: "transform 0.2s" }}
                />
                <Typography variant="body2" sx={{ flexGrow: 1 }}>{migration.label || migration.bundle}</Typography>
                <Chip size="small" variant="outlined" label={operations.length} />
            </ListItemButton>
            <Collapse in={open}>
                <List dense disablePadding sx={{ pl: 4 }}>
                    {operations.map((operation, index) => (
                        <ListItem key={index} sx={{ display: "flex", gap: 1, py: 0.25, px: 0 }}>
                            <Chip size="small" variant="outlined" color="primary" label={operation.action} />
                            <Typography variant="caption" color="text.secondary">{operationSummary(operation)}</Typography>
                        </ListItem>
                    ))}
                </List>
            </Collapse>
        </Box>
    );
}

type ServiceConfiguration = NonNullable<IServiceInstallationData["configurations"]>[number];

interface IConfigurationBundle {
    hid: string;
    /** Set only when the service ships the bundle config itself, i.e. when it owns the bundle. */
    name?: string;
    configurations: Array<ServiceConfiguration>;
}

/**
 * Config types do not agree on where their readable text sits — a view has `label`, others carry
 * `title` or only a `name`, and a translation has none of them. getLabel resolves that the same way
 * reference fields are resolved everywhere else, so this stays consistent with the rest of the UI.
 */
const configurationLabel = (configuration: ServiceConfiguration): string =>
    getLabel(configuration as unknown as IValues) || String(configuration._hid ?? "");

/**
 * Second line: the description when there is one. Otherwise the technical name, but only when it
 * differs from what is already shown — six action menus all labelled "Add" or "Delete" are
 * indistinguishable without it.
 */
const configurationDetail = (configuration: ServiceConfiguration, label: string): string | undefined => {
    if (typeof configuration.description === "string" && configuration.description) {
        return configuration.description;
    }
    const name = typeof configuration.name === "string" ? configuration.name : undefined;
    return name && name !== label ? name : undefined;
};

/** "2 entity · 10 field · 3 menu" — what the bundle receives, at a glance. */
const typeSummary = (configurations: Array<ServiceConfiguration>): string => {
    const counts = new Map<string, number>();
    for (const configuration of configurations) {
        counts.set(configuration.type, (counts.get(configuration.type) ?? 0) + 1);
    }
    return [...counts.entries()].map(([type, count]) => `${count} ${type}`).join(" · ");
};

/**
 * Group the delivered configuration by bundle — the way the core applies it, one migration per
 * bundle. The grouping is the point: a service may write into bundles it does not own, and that is
 * the operator's blast radius, which a flat list of objects would hide.
 */
const groupByBundle = (configurations: Array<ServiceConfiguration>): Array<IConfigurationBundle> => {
    const groups = new Map<string, IConfigurationBundle>();

    for (const configuration of configurations) {
        const hid = String(
            (configuration.type === "bundle" ? configuration._hid : configuration.bundle) ?? "",
        );
        const group = groups.get(hid) ?? { hid, configurations: [] };
        if (configuration.type === "bundle") {
            group.name = configuration.name;
        }
        group.configurations.push(configuration);
        groups.set(hid, group);
    }

    return [...groups.values()];
};

/** One bundle as a collapsible node: name, what it receives and how much, expands to the objects. */
function ConfigurationBundleNode({ bundle }: { bundle: IConfigurationBundle }) {
    const [open, setOpen] = useState(false);
    const t = useT();

    // A bundle the service only extends comes without its config, so its name has to be looked up.
    // Skipped when the service ships the bundle itself — the hook stays disabled without a path.
    const { data: existingBundle } = useConfiguration<IBundle>(
        !bundle.name && isValidHid(bundle.hid) ? `/bundles/${bundle.hid}` : undefined,
    );
    const name = bundle.name ?? existingBundle?.name ?? bundle.hid;

    return (
        <Box>
            <ListItemButton onClick={() => setOpen((value) => !value)} sx={{ px: 0, py: 0.25 }}>
                <ChevronRightIcon
                    fontSize="small"
                    sx={{ mr: 0.5, transform: open ? "rotate(90deg)" : "none", transition: "transform 0.2s" }}
                />
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Typography variant="body2">{String(name)}</Typography>
                    <Typography variant="caption" color="text.secondary">{typeSummary(bundle.configurations)}</Typography>
                </Box>
                {!bundle.name && (
                    <Chip size="small" variant="outlined" color="warning" label={t("Existing bundle")} sx={{ mr: 1 }} />
                )}
                <Chip size="small" variant="outlined" label={bundle.configurations.length} />
            </ListItemButton>
            <Collapse in={open}>
                <List dense disablePadding sx={{ pl: 4 }}>
                    {bundle.configurations.map((configuration, index) => {
                        const label = configurationLabel(configuration);
                        return (
                            <ListItem
                                key={index}
                                sx={{ py: 0.25, px: 0 }}
                                secondaryAction={
                                    <Chip size="small" variant="outlined" color="primary" label={configuration.type} />
                                }
                            >
                                <ListItemText
                                    primary={label}
                                    secondary={configurationDetail(configuration, label)}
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

/** A permission schema is a `__`-separated hierarchy (e.g. `Content__shipping`) — render each segment
 *  as a chip with a chevron between them to reflect the structure. */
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

/**
 * Reusable review of what installing (or updating) a service will apply: what the service says about
 * the versions involved, the permissions it requests, the workflow nodes it offers, the configuration
 * it delivers and the migrations it ships, as readable prose, tables and a tree. Driven by
 * {@link IServiceReviewData} + the service's node endpoints, so the install and the update flow show
 * the same thing; the only lookup of its own is the name of a bundle the service extends without
 * shipping.
 *
 * A section the service delivers nothing for is omitted rather than shown as empty.
 */
export default function ServiceInstallReview({ data, nodes = [] }: { data: IServiceReviewData; nodes?: Array<IServiceNodeEndpoint> }) {
    const t = useT();
    const releases = data.releaseNotes ?? [];
    const permissions = data.permissions ?? [];
    const migrations = data.migrations ?? [];
    const configurationBundles = groupByBundle(data.configurations ?? []);

    // A section the service delivers nothing for is left out entirely — a list of "None" headings
    // buries what the service actually does. Notes count as something delivered: a version whose
    // only content is "nothing changed for you" is a legitimate release.
    const deliversNothing = releases.length === 0
        && permissions.length === 0
        && nodes.length === 0
        && configurationBundles.length === 0
        && migrations.length === 0;

    if (deliversNothing) {
        return <Typography variant="body2" color="text.secondary">{t("This service does not deliver anything.")}</Typography>;
    }

    return (
        <Stack spacing={3}>
            {releases.length > 0 && (
                <Box>
                    <Typography variant="subtitle2" gutterBottom>{t("What the service says about this")}</Typography>
                    <ServiceReleaseNotes releases={releases} />
                </Box>
            )}

            {permissions.length > 0 && (
                <Box>
                    <Typography variant="subtitle2" gutterBottom>{t("Following permissions")}</Typography>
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
                                    // Omit<IPermission, "_hid"> collapses to the IValues index signature, so
                                    // the specific fields read as unknown — narrow them here.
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
            )}

            {nodes.length > 0 && (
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
            )}

            {configurationBundles.length > 0 && (
                <Box>
                    <Typography variant="subtitle2" gutterBottom>{t("Following configuration")}</Typography>
                    <List dense disablePadding>
                        {configurationBundles.map((bundle) => <ConfigurationBundleNode key={bundle.hid} bundle={bundle} />)}
                    </List>
                </Box>
            )}

            {migrations.length > 0 && (
                <Box>
                    <Typography variant="subtitle2" gutterBottom>{t("Following migrations")}</Typography>
                    <List dense disablePadding>
                        {migrations.map((migration, index) => <MigrationNode key={index} migration={migration} />)}
                    </List>
                </Box>
            )}
        </Stack>
    );
}
