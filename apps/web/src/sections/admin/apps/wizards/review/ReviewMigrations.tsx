import type { IAppMigration, IAppReviewFeature } from "herp-types";
import { Chip, Collapse, Icon, List, ListItem, ListItemButton, Text } from "herp-ui";
import { useState } from "react";
import { useT } from "../../../../../components/translation/Translation";
import { operationSummary } from "./reviewConfiguration";
import styles from "./ReviewTree.module.css";
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file The section of the install review with the migrations the app ships, as a tree: one node
 * per migration, which opens to its operations. Given the features of the review, a migration of a
 * feature names its feature. When that feature is not simply installed, a line says why its
 * migrations run: it is marked deleted, it stays off, or the update takes it over.
 */

/** A feature of the review by its hid, or undefined when the review does not know it. */
type FeatureLookup = (hid: string) => IAppReviewFeature | undefined;

/**
 * Why the migrations of a feature run although the feature is not simply installed. An installed
 * feature needs no line.
 */
function featureHintOf(feature: IAppReviewFeature, t: (text: string) => string): string | undefined {
    if (feature.state === "markedDeleted") {
        // Objects of the feature that are still alive need their migrations, else these would be
        // marked applied without ever running. The review lists them only in that case.
        return t("Marked deleted, but its objects are still here: their migrations run, nothing else of it is delivered.");
    }
    if (feature.state === "alreadyThere" && !feature.selected) {
        // A feature that is already there but held back still runs its migrations, so its objects
        // do not miss them.
        return t("Stays off, but its objects are already here: their migrations run.");
    }
    if (feature.state === "alreadyThere") {
        // A feature the update takes over counts as installed, so it runs the migrations of the update.
        return t("Already there: this update takes it over and runs its migrations.");
    }
    return undefined;
}

/**
 * One migration as a node that opens and closes: its label, its feature, why it runs when that
 * needs saying, and the number of its operations.
 */
function MigrationNode({ migration, featureOf }: { migration: IAppMigration; featureOf?: FeatureLookup }) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const operations = migration.operations ?? [];

    // Only a review that knows its features names the feature of a migration. A feature it does
    // not know is named by its hid.
    const featureHid = featureOf ? migration.feature : undefined;
    const feature = featureHid ? featureOf?.(featureHid) : undefined;
    const hint = feature ? featureHintOf(feature, t) : undefined;

    return (
        <li>
            <ListItemButton className={styles.node} onClick={() => setOpen((value) => !value)}>
                <Icon className={styles.chevron} name="chevron_right" size="md" data-open={open ? "" : undefined} />
                <span className={styles.text}>
                    <Text component="span" variant="body2">{migration.label || migration.bundle}</Text>
                    {hint && <Text variant="caption" color="muted">{hint}</Text>}
                </span>
                {featureHid && <Chip size="small" label={feature?.label ?? featureHid} />}
                <Chip size="small" variant="outlined" label={operations.length} />
            </ListItemButton>
            <Collapse in={open}>
                <List dense disablePadding className={styles.children}>
                    {operations.map((operation, index) => (
                        <ListItem key={index} className={styles.row}>
                            <Chip size="small" variant="outlined" color="primary" label={operation.action} />
                            <Text variant="caption" color="muted">{operationSummary(operation)}</Text>
                        </ListItem>
                    ))}
                </List>
            </Collapse>
        </li>
    );
}

export default function ReviewMigrations({ migrations, featureOf }: {
    migrations: Array<IAppMigration>;
    /** A feature of the review by its hid. Given, a migration of a feature names it and says why it runs. */
    featureOf?: FeatureLookup;
}) {
    const t = useT();
    if (migrations.length === 0) {
        return null;
    }
    return (
        <div>
            <Text className={u.mb05} variant="subtitle2">{t("Following migrations")}</Text>
            <List dense disablePadding>
                {migrations.map((migration, index) => <MigrationNode key={index} migration={migration} featureOf={featureOf} />)}
            </List>
        </div>
    );
}
