import type { DisplayLabelMode, FieldDisplayVariant, IFieldReference, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Typography, Skeleton } from '@mui/material';
import { useMemo } from 'react';
import { hasExpressions } from 'herp-expressions';
import { getHid, getLabel } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import getFetchPathById from '../../../../utils/getFetchPathById';
import useConfiguration from '../../../../utils/useConfiguration';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { derivePopulatePaths, resolveTemplate, withPopulate } from '../../../../utils/referenceTemplate';
import { useMergedDataContext } from '../../../../app/dataContext/DataContext';

interface IFieldReferenceDefaultWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    labelField?: string;
    variant?: FieldDisplayVariant;
    /** Optional herp-expressions template authored in the widget config.
     *  When set and resolvable, replaces the `labelField` lookup with the
     *  resolved string. Pills reference the linked entity's fields under
     *  the `field` context key (e.g. `{{context(field:./name;)}}`). */
    template?: string;
}

function FieldReferenceDefault(props: IFieldsDisplayWidgetProps<string | IValues, IFieldReference, IFieldWidget<IFieldReferenceDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant: FieldDisplayVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);

    // Populate the reference chains the template walks (derived from its
    // `referencedContent:/a/b` expressions) so nested paths resolve.
    const templatePopulate = derivePopulatePaths(widget?.configuration?.template);

    let contentUrl: string | undefined;
    if (value) {
        if (field.reference.type.startsWith('Content__')) {
            const referenceType = field.reference.type.split('__');
            contentUrl = referenceType[0] === 'Content' && referenceType.length === 3
                ? withPopulate(`/content/${referenceType[1]}/${referenceType[2]}/${getHid(value)}`, templatePopulate)
                : undefined;
        } else {
            // Config-type reference (Entity / Bundle / View / Form / AssetType / …):
            // resolve via the config endpoint (getFetchPathById) so the label
            // renders instead of a blank — configs carry a `label`.
            contentUrl = `${getFetchPathById(field.reference.type)}/${getHid(value)}`;
        }
    }

    const { data: content, isLoading } = useConfiguration<IValues>(contentUrl, { staleTime: 1000 * 60 * 5 });

    const { data: contextData } = useMergedDataContext();
    const template = widget?.configuration?.template;
    const templateOutput = useMemo<string | null>(
        () => (template && hasExpressions(template) && content ? resolveTemplate(template, content, contextData) : null),
        [template, content, contextData],
    );

    const referenceLabel = useMemo(() => {
        if (templateOutput !== null) return templateOutput;
        if (!content) return '';
        return getLabel(content, widget?.configuration?.labelField);
    }, [templateOutput, content, widget?.configuration?.labelField]);

    const hasValue = !!value && !!referenceLabel;

    if (value && isLoading) {
        return <Skeleton variant="circular" width={40} height={40} />;
    }

    return (
        <div>
            <HtmlComment text="Display Widget: FieldReferenceDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={hasValue}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <Typography variant={effectiveVariant} component="span">
                    {String(referenceLabel)}
                </Typography>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldReferenceDefault;
