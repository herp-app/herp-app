import type { ConfigChangeKind } from "herp-types";
import { Chip, Collapse, Icon, List, ListItem, ListItemButton, Stack, Text } from "herp-ui";
import { useState } from "react";
import { useT } from "../../../../../components/translation/Translation";
import useBundleDirectory from "../../../../../utils/useBundleDirectory";
import {
    type ChangeLookup, type IConfigurationBundle, changeChipOf, changeSummary, configurationDetail, configurationLabel,
    dockDetail, isDock, kindOf, orderByChange, typeSummary,
} from "./reviewConfiguration";
import styles from "./ReviewTree.module.css";
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file The section of the install review with the configuration the app delivers, as a tree: one
 * node per bundle, which opens to the objects of the bundle with their kind of change. The name of
 * a bundle the app does not ship comes from the bundle directory. An object of another unit the app
 * only adds entries to (a dock) says so, with what is added. The change of each document is looked
 * up by the document, so two documents with one hid show their own change. Given the names of the
 * features, an object a feature delivers also shows the name of its feature.
 */

/**
 * One bundle as a node that opens and closes: its name, a summary and the number of objects.
 * It opens to the objects.
 *
 * The node starts open when some, but not all, of its objects are new or changed. On an update
 * these are the few objects the operator wants to see.
 */
function ConfigurationBundleNode({ bundle, changes, featureLabelOf }: {
    bundle: IConfigurationBundle;
    changes: ChangeLookup;
    featureLabelOf?: (hid: string) => string;
}) {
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
        <li>
            <ListItemButton className={styles.node} onClick={() => setOpen((value) => !value)}>
                <Icon className={styles.chevron} name="chevron_right" size="md" data-open={open ? "" : undefined} />
                <span className={styles.text}>
                    <Text component="span" variant="body2">{String(name)}</Text>
                    <Text variant="caption" color="muted">
                        {known.length ? changeSummary(known, t) : typeSummary(bundle.configurations)}
                    </Text>
                </span>
                {!bundle.name && (
                    <Chip size="small" variant="outlined" color="warning" label={t("Existing bundle")} />
                )}
                <Chip size="small" variant="outlined" label={bundle.configurations.length} />
            </ListItemButton>
            <Collapse in={open}>
                <List dense disablePadding className={styles.children}>
                    {ordered.map(({ configuration, kind, index }) => {
                        const label = configurationLabel(configuration);
                        // A dock belongs to another unit: the app only adds entries to it.
                        const dock = isDock(changes, configuration);
                        const chip = kind ? changeChipOf(kind, dock) : undefined;
                        const detail = dock ? dockDetail(configuration, t) : configurationDetail(configuration, label);
                        // The change names the feature that delivers the document. A document of
                        // the core names none.
                        const feature = changes.get(configuration)?.feature;
                        return (
                            <ListItem
                                key={index}
                                className={styles.row}
                                // An unchanged object is dimmed, not hidden. The operator also
                                // wants to see what the app leaves alone.
                                data-unchanged={kind === "unchanged" ? "" : undefined}
                                secondaryAction={
                                    <Stack component="span" direction="row" spacing={0.5} alignItems="center">
                                        {feature && featureLabelOf && <Chip size="small" label={featureLabelOf(feature)} />}
                                        {chip && (
                                            <Chip size="small" variant={chip.variant} color={chip.color} label={t(chip.label)} />
                                        )}
                                        <Chip size="small" variant="outlined" color="primary" label={configuration.type} />
                                    </Stack>
                                }
                            >
                                <span className={styles.text}>
                                    <Text component="span" variant="body2">{label}</Text>
                                    {detail && <Text variant="caption" color="muted">{detail}</Text>}
                                </span>
                            </ListItem>
                        );
                    })}
                </List>
            </Collapse>
        </li>
    );
}

export default function ReviewConfigurationTree({ bundles, changes, featureLabelOf }: {
    bundles: Array<IConfigurationBundle>;
    changes: ChangeLookup;
    /** The name of a feature by its hid. Given, an object a feature delivers shows it as a chip. */
    featureLabelOf?: (hid: string) => string;
}) {
    const t = useT();
    if (bundles.length === 0) {
        return null;
    }
    return (
        <div>
            <Text className={u.mb05} variant="subtitle2">{t("Following configuration")}</Text>
            {/* An app delivers its whole bundle every time. So the counts of the changes are
                shown first, they say how big the step is. Each document counts once. */}
            {changes.size > 0 && (
                <Text className={`${u.block} ${u.mb1}`} variant="caption" color="muted">
                    {changeSummary([...changes.values()].map((change) => change.kind), t)}
                </Text>
            )}
            <List dense disablePadding>
                {bundles.map((bundle) => (
                    <ConfigurationBundleNode key={bundle.hid} bundle={bundle} changes={changes} featureLabelOf={featureLabelOf} />
                ))}
            </List>
        </div>
    );
}
