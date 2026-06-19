import type { DisplayLabelMode, FieldDisplayVariant, IFieldReference, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Typography, Skeleton } from '@mui/material';
import { useMemo } from 'react';
import { get as lodashGet } from 'lodash';
import { resolveDetailed, hasExpressions, type ResolverContext } from 'herp-expressions';
import { getHid, getLabel } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import useConfiguration from '../../../../utils/useConfiguration';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { derivePopulatePaths } from './derivePopulatePaths';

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
    if (field.reference.type.startsWith('Content__') && value) {
        const referenceType = field.reference.type.split('__');
        contentUrl = referenceType[0] === 'Content' && referenceType.length === 3
            ? `/content/${referenceType[1]}/${referenceType[2]}/${getHid(value)}`
            : undefined;
        if (contentUrl && templatePopulate.length) {
            contentUrl += '?' + templatePopulate.map((p) => 'populate=' + encodeURIComponent(p)).join('&');
        }
    }
    if (field.reference.type.startsWith('Entity') && value) {
        contentUrl = `/entities/${getHid(value)}`;
    }
    if (field.reference.type.startsWith('Bundle') && value) {
        contentUrl = `/bundles/${getHid(value)}`;
    }

    const { data: content, isLoading } = useConfiguration<IValues>(contentUrl, { staleTime: 1000 * 60 * 5 });

    const template = widget?.configuration?.template;
    const templateOutput = useMemo<string | null>(() => {
        if (!template || !hasExpressions(template)) return null;
        if (!content) return null;
        const resolverContext: ResolverContext = {
            resolvePath(contextKey, path) {
                // `referencedContent` is the current key; `field` is the legacy
                // alias kept for templates authored before the rename.
                if (contextKey !== 'referencedContent' && contextKey !== 'field') return undefined;
                const normalized = path.replace(/^\.?\//, '').replace(/\//g, '.');
                if (!normalized) return content;
                return lodashGet(content, normalized);
            },
        };
        const result = resolveDetailed(template, resolverContext);
        return typeof result.value === 'string' ? result.value : String(result.value ?? '');
    }, [template, content]);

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
