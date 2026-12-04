import type { IAppCoActivation, IAppReviewData } from "herp-types";
import { Stack, Text } from "herp-ui";
import { useCallback, useMemo } from "react";
import { useT } from "../../../../../components/translation/Translation";
import { neededByOf } from "../../shared/appReviewLabels";
import ReviewConfigurationTree from "./ReviewConfigurationTree";
import { changesOf, groupByBundle } from "./reviewConfiguration";
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file The section of the review with what a run also switches on in other installed apps. One
 * block per app, in the order of the answer (what another one needs comes first): its label and
 * version, the units of the run that need it, the features it switches on there, and the
 * configuration the run applies again in that app as a tree of its own. The tree counts only the
 * changes of that app, so a document with the same hid in the reviewed package never mixes in.
 * Without such apps the section is not there.
 */

/** One other app: what needs it, what it switches on, and its configuration. */
function CoActivationBlock({ review, entry }: { review: IAppReviewData; entry: IAppCoActivation }) {
    const t = useT();
    const { configurations, changes, features } = entry;
    const bundles = useMemo(() => groupByBundle(configurations), [configurations]);
    const changeLookup = useMemo(() => changesOf(configurations, changes), [configurations, changes]);
    // The block names its app already, so a feature of it is named by its own label.
    const featureLabelOf = useCallback(
        (hid: string) => features.find((feature) => feature.hid === hid)?.label ?? hid,
        [features],
    );

    // An installed feature is not switched on by the run, and one that is not selected stays off.
    const switchedOn = features.filter((feature) => feature.selected && feature.state !== "installed").map((feature) => feature.label);

    return (
        <div data-app={entry.app}>
            <Stack direction="row" spacing={1} alignItems="baseline" flexWrap="wrap">
                <Text component="span" variant="body2">{`${entry.label} ${entry.version}`}</Text>
                {entry.neededBy.length > 0 && (
                    <Text component="span" variant="caption" color="muted">{`· ${neededByOf(review, entry.neededBy, t)}`}</Text>
                )}
            </Stack>
            {switchedOn.length > 0 && <Text className={u.mb1} variant="body2">{switchedOn.join(", ")}</Text>}
            <ReviewConfigurationTree bundles={bundles} changes={changeLookup} featureLabelOf={featureLabelOf} />
        </div>
    );
}

export default function ReviewAlsoActivates({ review }: { review: IAppReviewData }) {
    const t = useT();
    const entries = review.alsoActivates ?? [];
    if (entries.length === 0) {
        return null;
    }
    return (
        <div>
            <Text className={u.mb05} variant="subtitle2">{t("Also switches on in other apps")}</Text>
            <Stack spacing={2}>
                {entries.map((entry) => <CoActivationBlock key={entry.app} review={review} entry={entry} />)}
            </Stack>
        </div>
    );
}
