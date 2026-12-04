import type { IAppReviewData, IAppReviewRequirement } from "herp-types";
import { Text } from "herp-ui";
import { useT } from "../../../../../components/translation/Translation";
import { appLabelOf, requirementLabelOf } from "../../shared/appReviewLabels";

/**
 * @file One entry of a `requires` list in the review, as one line: "Needs <unit> · <how this
 * instance meets it>". The unit is named by the entry's label, else by the name the answer gives
 * it, else by its hid. A refused entry shows the server's problem as it is, and the whole line is
 * in warning colour. The Features section and the requirements of the cores both use it.
 */

/** How this instance meets the entry, in words. */
function stateTextOf(review: IAppReviewData | undefined, entry: IAppReviewRequirement, t: (text: string) => string): string | undefined {
    switch (entry.state) {
        case "delivered":
            return t("comes with this run");
        case "activatesAlso":
            return t("switched on with it");
        case "installed":
            return t("installed");
        case "coActivated":
            // The api names the app that switches it on. Without it, it is just another app.
            return entry.app ? `${t("switched on in")} ${appLabelOf(review, entry.app)}` : t("from another installed app");
        case "otherApp":
            return t("from another installed app");
        case "refused":
            return entry.problem;
        default:
            return undefined;
    }
}

export default function ReviewRequirementLine({ review, entry }: {
    /** The answer the entry belongs to. It names the units, the features and the other apps. */
    review: IAppReviewData | undefined;
    entry: IAppReviewRequirement;
}) {
    const t = useT();
    const needs = `${t("Needs")} ${requirementLabelOf(review, entry)}`;
    const state = stateTextOf(review, entry, t);
    return (
        <Text component="div" variant="caption" color={entry.state === "refused" ? "warning" : "muted"}>
            {state ? `${needs} · ${state}` : needs}
        </Text>
    );
}
