import type { FieldPath, IAppReviewData, IValues } from "herp-types";
import type { ReactElement } from "react";
import type { IFeatureRow } from "../../shared/appFeatures";
import { StatusChip, Text } from "herp-ui";
import { useCallback, useMemo } from "react";
import Form from "../../../../../components/forms/Form";
import useFormResync from "../../../../../components/forms/useFormResync";
import { useT } from "../../../../../components/translation/Translation";
import generateTemporaryHid from "../../../../../utils/generateTemporaryHid";
import { chosenFromForm, featureChipOf, featureChoiceSchema, featureChoiceValues, featureRowsOf, sameChoice } from "../../shared/appFeatures";
import { neededByOf } from "../../shared/appReviewLabels";
import ReviewRequirementLine from "./ReviewRequirementLine";
import styles from "./ReviewFeatures.module.css";
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file The Features section of the install, update and activation reviews: one checkbox per
 * feature of the package, in package order, in one herp Form. A row shows the label, the technical
 * name when it differs, the description, a chip for a state the operator cannot change, and its
 * lines: what needs it, why it is marked deleted, and how each of its requirements is met. Nothing
 * applies before the run, so the Form reports changes only (checkboxes, no save). The rows come
 * from the answer on screen and the operator's choice. A new answer re-seeds the Form, also its
 * locks. The Form sends its values again after a re-seed, so a choice is reported only when the set
 * of switchable features that are on differs from what the rows show. Without features in the
 * answer the section is not there. The state chips and the "Needed by" line come from the shared
 * helpers, so the Features tab of the app page shows the same.
 */

const FEATURE_CHOICE_FORM_HID = generateTemporaryHid("Form");

/** What the Form shows: the value of each checkbox, and the keys of the locked ones. */
interface IFeatureForm {
    values: IValues;
    locked: Array<string>;
}

/** One feature: its checkbox from the Form, then its name, chip and lines. */
function FeatureRow({ review, row, children }: { review: IAppReviewData | undefined; row: IFeatureRow; children: ReactElement }) {
    const t = useT();
    const chip = featureChipOf(row.look, t);
    const hasLines = row.requiredBy.length > 0 || row.look === "markedDeleted" || row.requires.length > 0;
    return (
        <div data-look={row.look}>
            <div className={styles.head}>
                <div className={styles.field}>{children}</div>
                {row.name !== row.label && <Text className={styles.name} variant="caption" color="muted">{row.name}</Text>}
                {chip && <StatusChip className={styles.chip} label={chip.label} color={chip.color} />}
            </div>
            {hasLines && (
                <div className={styles.lines}>
                    {row.requiredBy.length > 0 && (
                        <Text component="div" variant="caption" color="muted">{neededByOf(review, row.requiredBy, t)}</Text>
                    )}
                    {row.look === "markedDeleted" && (
                        <Text component="div" variant="caption" color="muted">
                            {t("Its feature yml is marked deleted on this instance.")}
                        </Text>
                    )}
                    {row.requires.map((entry, index) => <ReviewRequirementLine key={index} review={review} entry={entry} />)}
                </div>
            )}
        </div>
    );
}

export default function ReviewFeatures({ review, chosen, onChoice }: {
    /** The answer on screen: the last good one, also while the next one loads or is refused. */
    review: IAppReviewData | undefined;
    /** The operator's choice: the hids of the switchable features that are on. Undefined before the first change. */
    chosen: ReadonlyArray<string> | undefined;
    /** Called with the new choice, sorted, when the operator changes it. */
    onChoice: (chosen: Array<string>) => void;
}) {
    const t = useT();
    const features = review?.features;

    const rows = useMemo(() => featureRowsOf(features ?? [], chosen), [features, chosen]);
    // Labels, descriptions and locks come from the answer alone, so the choice does not rebuild them.
    const schema = useMemo(() => featureChoiceSchema(featureRowsOf(features ?? [])), [features]);
    const form = useMemo<IFeatureForm>(() => ({
        values: featureChoiceValues(rows),
        locked: rows.filter((row) => row.locked).map((row) => row.key),
    }), [rows]);
    const { resetSignal, formSent } = useFormResync(form);

    const change = useCallback((submitted: IValues) => {
        formSent({
            values: { _hid: "", ...Object.fromEntries(rows.map((row) => [row.key, submitted[row.key] === true])) },
            locked: form.locked,
        });
        // A re-seed makes the Form send what the rows show. Only a change of the operator differs.
        const next = chosenFromForm(rows, submitted);
        if (!sameChoice(next, chosenFromForm(rows, form.values))) {
            onChoice(next);
        }
    }, [rows, form, formSent, onChoice]);

    const rowsByKey = useMemo(() => new Map(rows.map((row) => [row.key, row])), [rows]);
    const fieldWrapper = useCallback(({ children, path }: { children: ReactElement; path: FieldPath }) => {
        const row = rowsByKey.get(String(path[path.length - 1]));
        return row ? <FeatureRow review={review} row={row}>{children}</FeatureRow> : children;
    }, [rowsByKey, review]);

    if (!features?.length) {
        return null;
    }
    return (
        <div>
            <Text className={u.mb05} variant="subtitle2">{t("Features")}</Text>
            <Form
                hid={FEATURE_CHOICE_FORM_HID}
                name="appFeatureChoice"
                schema={schema}
                values={form.values}
                publishContext={false}
                showSaveButton={false}
                appliesOnChange={false}
                onChange={change}
                resetSignal={resetSignal}
                fieldWrapper={fieldWrapper}
            />
        </div>
    );
}
