import type { IAppReviewData } from "herp-types";
import { Stack, Text } from "herp-ui";
import { useT } from "../../../../../components/translation/Translation";
import { unitLabelOf } from "../../shared/appReviewLabels";
import ReviewRequirementLine from "./ReviewRequirementLine";
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file The section of the review with what the cores of the package require: per core that
 * declares `requires`, the name of its bundle, and one line per entry with how this instance meets
 * it. The section is shown whenever the answer carries requirements, also for a package without
 * features. Without them it is not there.
 */

export default function ReviewRequirements({ review }: { review: IAppReviewData }) {
    const t = useT();
    const cores = review.requirements ?? [];
    if (cores.length === 0) {
        return null;
    }
    return (
        <div>
            <Text className={u.mb05} variant="subtitle2">{t("Requirements")}</Text>
            <Stack spacing={1}>
                {cores.map((core) => (
                    <Stack key={core.bundle} direction="row" spacing={2} alignItems="baseline" flexWrap="wrap">
                        <Text component="span" variant="body2">{unitLabelOf(review, core.bundle)}</Text>
                        <div>
                            {core.requires.map((entry, index) => <ReviewRequirementLine key={index} review={review} entry={entry} />)}
                        </div>
                    </Stack>
                ))}
            </Stack>
        </div>
    );
}
