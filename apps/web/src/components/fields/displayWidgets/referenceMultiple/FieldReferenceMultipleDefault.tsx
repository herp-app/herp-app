import type { DisplayLabelMode, FieldDisplayVariant, IFieldReferenceMultiple, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { parseContentType } from 'herp-types';
import { Box, Chip, Link, Skeleton, Typography } from '@mui/material';
import { useMemo } from 'react';
import { has } from 'lodash';
import { getHid } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import getFetchPathById from '../../../../utils/getFetchPathById';
import useConfiguration from '../../../../utils/useConfiguration';
import { isNotFoundError } from '../../../../utils/useContentById';
import { QUIET_FORBIDDEN, retryUnlessQuiet } from '../../../../utils/quietStatuses';
import { derivePopulatePaths, withPopulate } from '../../../../utils/referenceTemplate';
import { effectiveLabelTemplate, resolveReferenceLabel, useEntityReferenceLabel } from '../../../../utils/useReferenceLabel';
import { useMergedDataContext } from '../../../../app/dataContext/DataContext';
import useTabNavigate from '../../../../app/tabs/useTabNavigate';
import { useT } from '../../../translation/Translation';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { useReferenceTypeLabel } from '../../inputWidgets/referenceMultiple/ReferenceTypeLabel';
import { referenceTypeOf } from '../../inputWidgets/referenceMultiple/referenceMultipleTargets';

/**
 * @file Default display widget of a reference-multiple field: the linked record's label, resolved
 * with the reference label of the record's OWN entity (a referenceMultiple links records of
 * different entities), behind a chip with that entity's label. A content record opens on click.
 * A `multiple` of it renders each item through this widget. A config record is read only where its
 * route is known (`READABLE_CONFIG_TYPES`) and otherwise shown by its hid; only a missing content
 * record says so in place.
 */

interface IFieldReferenceMultipleDefaultConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

/** The config types `getFetchPathById` has a route for. Any other config type would build a route
 *  that does not exist: such a record is shown by its hid, without a read. */
const READABLE_CONFIG_TYPES: ReadonlySet<string> = new Set(['Entity', 'Bundle', 'View', 'Form', 'AssetType', 'Display', 'Menu', 'Dashboard', 'Layout', 'Workflow']);

function FieldReferenceMultipleDefault(props: IFieldsDisplayWidgetProps<string | IValues, IFieldReferenceMultiple, IFieldWidget<IFieldReferenceMultipleDefaultConfiguration>>) {
    const { value, field, display, widget } = props;
    const t = useT();
    const { goToContent } = useTabNavigate();
    const variant = widget?.configuration?.variant ?? 'default';
    const effectiveVariant: FieldDisplayVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);

    const hid = getHid(value);
    // The type comes from the value, not the field: the field may accept many (or any) types.
    const type = referenceTypeOf(hid);
    const contentRef = type ? parseContentType(type) : undefined;
    const typeLabel = useReferenceTypeLabel(type);

    // The label template of the record's entity, resolved before the fetch: the reference chains
    // it walks decide what has to be populated. Config records (Entity, View, …) carry their own
    // label and have none.
    const entityTemplate = useEntityReferenceLabel(contentRef ? type : undefined);
    const template = effectiveLabelTemplate(undefined, entityTemplate);
    const templatePopulate = derivePopulatePaths(template);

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
        } else if (READABLE_CONFIG_TYPES.has(type)) {
            recordUrl = `${getFetchPathById(type)}/${hid}`;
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

    const { data: contextData } = useMergedDataContext();
    const label = useMemo(
        () => resolveReferenceLabel({ content: record, entityTemplate, contextData }),
        [record, entityTemplate, contextData],
    );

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
                    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, maxWidth: '100%', verticalAlign: 'middle' }}>
                        {typeLabel && (
                            <Chip
                                size="small"
                                variant="outlined"
                                label={typeLabel}
                                sx={{ height: 20, fontSize: '0.7rem', flexShrink: 0 }}
                            />
                        )}
                        {notice && (
                            <Typography variant={effectiveVariant} component="span" color="text.secondary">
                                {notice}
                            </Typography>
                        )}
                        {!notice && (contentRef
                            ? (
                                <Link
                                    component="button"
                                    type="button"
                                    variant={effectiveVariant}
                                    underline="hover"
                                    sx={{ textAlign: 'left', cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis' }}
                                    onClick={(event) => { event.stopPropagation(); void goToContent(hid); }}
                                >
                                    {text}
                                </Link>
                            )
                            : (
                                <Typography variant={effectiveVariant} component="span">
                                    {text}
                                </Typography>
                            ))}
                    </Box>
                )}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldReferenceMultipleDefault;
