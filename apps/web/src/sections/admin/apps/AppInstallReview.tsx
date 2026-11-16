import type { IAppInstallationData, IAppReviewData, IAppMigration, IMigrationOperation, IAppNodeEndpoint, IValues, IBundle, ConfigChangeKind } from "herp-types";
import { useState } from "react";
import { Alert, Box, Chip, Collapse, List, ListItem, ListItemButton, ListItemText, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { useT } from "../../../components/translation/Translation";
import { getLabel, isHidOrTempId } from "../../../utils/helper";
import useConfiguration from "../../../utils/useConfiguration";
import AppReleaseNotes from "./AppReleaseNotes";
import { sidecarRuns } from "./appSidecars";

/**
 * @file Review of what an app install or update applies, shown by both wizards before the operator
 * consents. It shows the versions, notes, permissions, the ask to act as the user, ports, sidecars,
 * workflow nodes, configuration and migrations of the app. The wizards pass the choice of optional
 * sidecars (the install its new choice, the update the stored one it keeps), so the review also
 * says which sidecars run. For an app herp does not run, it only says that no sidecar is started.
 */

/** Compact identifier for a migration operation — the entity/field/key it touches. */
const operationSummary = (operation: IMigrationOperation): string => {
    const params = operation.params as Record<string, unknown>;
    return [params.entity, params.name ?? params.field, params.key]
        .filter(Boolean)
        .map(String)
        .join(" · ");
};

/** One migration as a collapsible node: label + operation count, expands to its operations. */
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

type AppConfiguration = NonNullable<IAppInstallationData["configurations"]>[number];

interface IConfigurationBundle {
    hid: string;
    /** Set only when the app ships the bundle config itself, i.e. when it owns the bundle. */
    name?: string;
    configurations: Array<AppConfiguration>;
}

/** What installing each object would do, by hid. Empty when the core did not work it out. */
type ChangeMap = Map<string, ConfigChangeKind>;

const kindOf = (changes: ChangeMap, configuration: AppConfiguration): ConfigChangeKind | undefined =>
    changes.get(String(configuration._hid ?? ""));

/**
 * Config types do not agree on where their readable text sits — a view has `label`, others carry
 * `title` or only a `name`, and a translation has none of them. getLabel resolves that the same way
 * reference fields are resolved everywhere else, so this stays consistent with the rest of the UI.
 */
const configurationLabel = (configuration: AppConfiguration): string =>
    getLabel(configuration as unknown as IValues) || String(configuration._hid ?? "");

/**
 * Second line: the description when there is one. Otherwise the technical name, but only when it
 * differs from what is already shown — six action menus all labelled "Add" or "Delete" are
 * indistinguishable without it.
 */
const configurationDetail = (configuration: AppConfiguration, label: string): string | undefined => {
    if (typeof configuration.description === "string" && configuration.description) {
        return configuration.description;
    }
    const name = typeof configuration.name === "string" ? configuration.name : undefined;
    return name && name !== label ? name : undefined;
};

/**
 * How each verdict reads. Unchanged is deliberately mute — the eye should land on what moves, and
 * on an update most of a package does not.
 */
const CHANGE_CHIP: Record<ConfigChangeKind, { label: string; color: "success" | "warning" | "default"; variant: "filled" | "outlined" }> = {
    create: { label: "new", color: "success", variant: "filled" },
    update: { label: "changed", color: "warning", variant: "filled" },
    unchanged: { label: "unchanged", color: "default", variant: "outlined" },
    unknown: { label: "unknown", color: "default", variant: "outlined" },
};

/** Verdicts first, in the order they matter, so a long list opens on what it will do. */
const CHANGE_ORDER: Record<ConfigChangeKind, number> = { create: 0, update: 1, unknown: 2, unchanged: 3 };

/** "3 new · 2 changed · 24 unchanged" — the size of the step, before anything is expanded. */
const changeSummary = (kinds: Array<ConfigChangeKind>, t: (text: string) => string): string => {
    const counts = new Map<ConfigChangeKind, number>();
    for (const kind of kinds) {
        counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
    return (Object.keys(CHANGE_ORDER) as Array<ConfigChangeKind>)
        .filter((kind) => counts.get(kind))
        .map((kind) => `${counts.get(kind)} ${t(CHANGE_CHIP[kind].label)}`)
        .join(" · ");
};

/** "2 entity · 10 field · 3 menu" — what the bundle receives, at a glance. */
const typeSummary = (configurations: Array<AppConfiguration>): string => {
    const counts = new Map<string, number>();
    for (const configuration of configurations) {
        counts.set(configuration.type, (counts.get(configuration.type) ?? 0) + 1);
    }
    return [...counts.entries()].map(([type, count]) => `${count} ${type}`).join(" · ");
};

/**
 * Group the delivered configuration by bundle — the way the core applies it, one migration per
 * bundle. The grouping is the point: an app may write into bundles it does not own, and that is
 * the operator's blast radius, which a flat list of objects would hide.
 */
const groupByBundle = (configurations: Array<AppConfiguration>): Array<IConfigurationBundle> => {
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

/**
 * One bundle as a collapsible node: name, what it receives and how much, expands to the objects.
 *
 * Opens by itself when something in it moves. On a first install that is everything and the node
 * stays shut, which is right — there is nothing to compare. On an update it is the two or three
 * objects the operator came to see.
 */
function ConfigurationBundleNode({ bundle, changes }: { bundle: IConfigurationBundle; changes: ChangeMap }) {
    const t = useT();

    const kinds = bundle.configurations.map((configuration) => kindOf(changes, configuration));
    const known = kinds.filter((kind): kind is ConfigChangeKind => kind !== undefined);
    const moving = known.filter((kind) => kind !== "unchanged").length;
    // Everything moving is a first install: nothing to single out, so it stays closed.
    const [open, setOpen] = useState(moving > 0 && moving < bundle.configurations.length);

    // Verdicts first, and within a verdict the delivered order, which is the author's.
    const ordered = bundle.configurations
        .map((configuration, index) => ({ configuration, kind: kinds[index], index }))
        .sort((a, b) => {
            const rank = (kind?: ConfigChangeKind) => (kind ? CHANGE_ORDER[kind] : CHANGE_ORDER.unknown);
            return rank(a.kind) - rank(b.kind) || a.index - b.index;
        });

    // A bundle the app only extends comes without its config, so its name has to be looked up.
    // Skipped when the app ships the bundle itself — the hook stays disabled without a path.
    const { data: existingBundle } = useConfiguration<IBundle>(
        !bundle.name && isHidOrTempId(bundle.hid) ? `/bundles/${bundle.hid}` : undefined,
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
                        const verdict = kind ? CHANGE_CHIP[kind] : undefined;
                        const still = kind === "unchanged";
                        return (
                            <ListItem
                                key={index}
                                // Dimmed rather than hidden: seeing that an app leaves something
                                // alone is worth as much as seeing what it touches.
                                sx={{ py: 0.25, px: 0, opacity: still ? 0.55 : 1 }}
                                secondaryAction={
                                    <Box sx={{ display: "flex", gap: 0.5 }}>
                                        {verdict && (
                                            <Chip size="small" variant={verdict.variant} color={verdict.color} label={t(verdict.label)} />
                                        )}
                                        <Chip size="small" variant="outlined" color="primary" label={configuration.type} />
                                    </Box>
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
 * Reusable review of what installing (or updating) an app will apply: what the app says about
 * the versions involved, the permissions it requests, the workflow nodes it offers, the configuration
 * it delivers and the migrations it ships, as readable prose, tables and a tree. Driven by
 * {@link IAppReviewData} + the app's node endpoints, so the install and the update flow show
 * the same thing; the only lookup of its own is the name of a bundle the app extends without
 * shipping.
 *
 * A section the app delivers nothing for is omitted rather than shown as empty.
 */
export default function AppInstallReview({ data, nodes = [], sidecarChoice, managed = true }: {
    data: IAppReviewData;
    nodes?: Array<IAppNodeEndpoint>;
    /** The choice of optional sidecars the install or update applies. Without it an optional sidecar shows its default. */
    sidecarChoice?: Record<string, boolean>;
    /** Whether herp runs the app. Only then are its sidecars started. */
    managed?: boolean;
}) {
    const t = useT();
    const releases = data.releaseNotes ?? [];
    const permissions = data.permissions ?? [];
    const migrations = data.migrations ?? [];
    const ingress = data.manifest?.ingress ?? [];
    const sidecars = data.sidecars ?? [];
    const configurationBundles = groupByBundle(data.configurations ?? []);
    const changes: ChangeMap = new Map((data.changes ?? []).map((change) => [change.hid, change.kind]));

    // A section the app delivers nothing for is left out entirely — a list of "None" headings
    // buries what the app actually does. Notes count as something delivered: a version whose
    // only content is "nothing changed for you" is a legitimate release.
    const deliversNothing = releases.length === 0
        && permissions.length === 0
        && ingress.length === 0
        && sidecars.length === 0
        && nodes.length === 0
        && configurationBundles.length === 0
        && migrations.length === 0
        && data.actAsUser !== true
        && data.publicApi === undefined;

    if (deliversNothing) {
        return <Typography variant="body2" color="text.secondary">{t("This app does not deliver anything.")}</Typography>;
    }

    return (
        <Stack spacing={3}>
            {releases.length > 0 && (
                <Box>
                    <Typography variant="subtitle2" gutterBottom>{t("What the app says about this")}</Typography>
                    <AppReleaseNotes releases={releases} images={data.releaseImages} />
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

            {data.actAsUser === true && (
                <Box>
                    <Typography variant="subtitle2" gutterBottom>{t("Acting as the user")}</Typography>
                    <Alert severity="warning">
                        {t("Every signed-in request to the app's api — from its pages and widgets, or from another app acting for the user — and each of its workflow nodes carries a short-lived token of that user: the app reads and writes data with that user's permissions. It cannot administer the installation, except through workflows it starts, which run as that user with all of their rights. The records it writes name that user.")}
                    </Alert>
                </Box>
            )}

            {data.publicApi !== undefined && (
                <Box>
                    <Typography variant="subtitle2" gutterBottom>{t("A public api through herp Cloud")}</Typography>
                    <Alert severity="warning">
                        {t("herp Cloud will reach this app's api from the internet under https://<slug>.cloud.herp.app/$prefix$/… — once this instance is connected and the subscription covers the app. Every call needs an api key with cloud access and runs with the rights of the key's user. You can move the prefix or take the public api away on the app's page.", { "$prefix$": data.publicApi.prefix })}
                    </Alert>
                </Box>
            )}

            {ingress.length > 0 && (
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
            )}

            {sidecars.length > 0 && !managed && (
                <Box>
                    <Typography variant="subtitle2" gutterBottom>{t("Following sidecars")}</Typography>
                    <Typography variant="body2" color="text.secondary">
                        {t("herp does not run this app, so it starts none of its sidecars.")}
                    </Typography>
                </Box>
            )}

            {sidecars.length > 0 && managed && (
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
                    {/* Said before the tree: an app delivers its whole bundle every time, so the
                        count of what it contains says nothing about the size of the step. */}
                    {changes.size > 0 && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1 }}>
                            {changeSummary([...changes.values()], t)}
                        </Typography>
                    )}
                    <List dense disablePadding>
                        {configurationBundles.map((bundle) => (
                            <ConfigurationBundleNode key={bundle.hid} bundle={bundle} changes={changes} />
                        ))}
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
