import type { DisplayLabelMode, FieldDisplayVariant, IFieldReferenceMultiple, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { parseContentType } from 'herp-types';
import { Chip, Link, Skeleton, Text } from 'herp-ui';
import { useMemo } from 'react';
import { has } from 'lodash';
import { getHid } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import getRestPath from '../../../../utils/getRestPath';
import useConfiguration from '../../../../utils/useConfiguration';
import { isNotFoundError } from '../../../../utils/useContentById';
import { QUIET_FORBIDDEN, retryUnlessQuiet } from '../../../../utils/quietStatuses';
import { derivePopulatePaths, withPopulate } from '../../../../utils/referenceTemplate';
import { useReferenceLabeller, widgetLabelTemplate } from '../../../../utils/useReferenceLabel';
import useTabNavigate from '../../../../app/tabs/useTabNavigate';
import { useT } from '../../../translation/Translation';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { useReferenceTypeLabel } from '../../inputWidgets/referenceMultiple/ReferenceTypeLabel';
import { referenceTypeOf } from '../../inputWidgets/referenceMultiple/referenceMultipleTargets';
import styles from './FieldReferenceMultipleDefault.module.css';

/**
 * @file Default display widget of a reference-multiple field: the linked record's label — the
 * widget's label override (`labelTemplate`), else the record's own label (`_label`, which the api
 * resolves with the reference label of the record's OWN entity: a referenceMultiple links records
 * of different entities) — behind a chip with that entity's label. A content record opens on click.
 * A `multiple` of it renders each item through this widget. A config record is read only when its
 * type has a REST path (getRestPath). Otherwise it is shown by its hid. Only a missing content
 * record says so in place. The override names the record only when it fits the record's type
 * (useReferenceLabeller).
 */

interface IFieldReferenceMultipleDefaultConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
    /** Label override with pills of the linked record; empty shows the record's own label. */
    template?: string;
}

function FieldReferenceMultipleDefault(props: IFieldsDisplayWidgetProps<string | IValues, IFieldReferenceMultiple, IFieldWidget<IFieldReferenceMultipleDefaultConfiguration>>) {
    const { value, field, display, widget } = props;
    const t = useT();
    const { goToContent } = useTabNavigate();
    const variant = widget?.configuration?.variant ?? 'default';
    const effectiveVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);

    const hid = getHid(value);
    // The type comes from the value, not the field: the field may accept many (or any) types.
    const type = referenceTypeOf(hid);
    const contentRef = type ? parseContentType(type) : undefined;
    const typeLabel = useReferenceTypeLabel(type);

    // The widget's label override, known before the fetch: the reference chains it walks decide
    // what has to be populated. Without it the record brings its own label (`_label`); config
    // records (Entity, View, …) carry their own `label`.
    const template = contentRef ? widgetLabelTemplate(widget) : undefined;
    const templatePopulate = derivePopulatePaths(template);
    // One override for every type of the field: it names the record only when it fits its type.
    const labelTypes = useMemo(() => (type ? [type] : []), [type]);
    const labelOf = useReferenceLabeller(template, labelTypes);

    // A value populated by the list request (an object carrying its hid and every path the
    // template walks) is the record — no fetch of its own.
    const embedded = value && typeof value === 'object' && '_hid' in value
        && templatePopulate.every((populatePath) => has(value, populatePath))
        ? value
        : undefined;

    let recordUrl: string | undefined;
    if (hid && type && !embedded) {
        if (contentRef) {
            recordUrl = withPopulate(`/content/${contentRef.bundle}/${contentRef.entity}/${hid}`, templatePopulate);
        } else {
            // A config type without a REST path is shown by its hid, without a read.
            const configPath = getRestPath(type);
            recordUrl = configPath ? `${configPath}/${hid}` : undefined;
        }
    }
    // A list of links may point at records of entities the viewer cannot read: that is an
    // expected answer (quiet 403), shown in place. A missing record (404) is not asked for again.
    const { data: fetched, isLoading, error } = useConfiguration<IValues>(recordUrl, {
        staleTime: 1000 * 60 * 5,
        ...QUIET_FORBIDDEN,
        retry: (failureCount, failure) => !isNotFoundError(failure) && retryUnlessQuiet(failureCount, failure),
    });
    const record = embedded ?? fetched;

    const label = useMemo(() => labelOf(record), [record, labelOf]);

    if (hid && recordUrl && isLoading) {
        return <Skeleton variant="text" width={160} />;
    }

    const status = record ? undefined : error?.response?.status;
    // In place of the label: the content record is gone, or the viewer may not read the record. A
    // config record that cannot be found is shown by its hid.
    const notice = status === 404 && contentRef
        ? t("The referenced record no longer exists.")
        : status === 403 ? t("No access to this record.") : undefined;
    const text = label || hid;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldReferenceMultipleDefault " />
            <FieldDisplayLabel field={field} hasValue={!!hid} mode={labelMode} inlineVariant={effectiveVariant}>
                {hid && (
                    <span className={styles.root}>
                        {typeLabel && (
                            <Chip
                                size="small"
                                variant="outlined"
                                label={typeLabel}
                                className={styles.typeChip}
                            />
                        )}
                        {notice && (
                            <Text variant={effectiveVariant} component="span" color="muted">
                                {notice}
                            </Text>
                        )}
                        {!notice && (contentRef
                            ? (
                                <Link
                                    component="button"
                                    type="button"
                                    variant={effectiveVariant}
                                    underline="hover"
                                    className={styles.recordLink}
                                    onClick={(event) => { event.stopPropagation(); void goToContent(hid); }}
                                >
                                    {text}
                                </Link>
                            )
                            : (
                                <Text variant={effectiveVariant} component="span">
                                    {text}
                                </Text>
                            ))}
                    </span>
                )}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldReferenceMultipleDefault;
