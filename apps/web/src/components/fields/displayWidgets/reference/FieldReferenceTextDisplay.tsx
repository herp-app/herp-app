import type { DisplayLabelMode, IFieldReference, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { parseContentType } from 'herp-types';
import { Skeleton } from '@mui/material';
import { useMemo } from 'react';
import { hasExpressions } from 'herp-expressions';
import { getHid } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import useConfiguration from '../../../../utils/useConfiguration';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { MarkdownRenderer } from '../string/FieldStringMarkdown';
import { derivePopulatePaths, resolveTemplate, withPopulate } from '../../../../utils/referenceTemplate';
import { useMergedDataContext } from '../../../../app/dataContext/DataContext';

/**
 * @file Display widget of a reference field that renders a markdown template against the
 * referenced document.
 */

interface IFieldReferenceTextWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    /** Markdown template composed by the user. Expressions pull values from the
     *  referenced entity under the `referencedContent` context, e.g.
     *  `**{{context(referencedContent:./name)}}** — {{context(referencedContent:./city)}}`. */
    text?: string;
}

/**
 * Reference display widget that renders a user-authored MARKDOWN template,
 * resolving expressions against the REFERENCED entity's fields
 * (`referencedContent` context, incl. populated reference chains). Lets you
 * freely compose the displayed text/markdown from the referenced document —
 * unlike FieldReferenceDefault, which renders a plain-text label/template.
 */
function FieldReferenceTextDisplay(props: IFieldsDisplayWidgetProps<string | IValues, IFieldReference, IFieldWidget<IFieldReferenceTextWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const labelMode = resolveDisplayLabel(widget, display);
    const template = widget?.configuration?.text;

    // Populate the reference chains the template walks (e.g.
    // `referencedContent:/products.title` → populate `products`) so nested
    // paths resolve at runtime. Derived from the template — no extra config.
    const populate = useMemo(() => derivePopulatePaths(template), [template]);

    // Resolve the referenced content (source of the template values). Same
    // per-item, React-Query-cached fetch reference widgets use.
    let contentUrl: string | undefined;
    if (field.reference.type.startsWith('Content__') && value) {
        const referenceRef = parseContentType(field.reference.type);
        contentUrl = referenceRef
            ? withPopulate(`/content/${referenceRef.bundle}/${referenceRef.entity}/${getHid(value)}`, populate)
            : undefined;
    }
    const { data: content, isLoading } = useConfiguration<IValues>(contentUrl, { staleTime: 1000 * 60 * 5 });
    const { data: contextData } = useMergedDataContext();
    const output = useMemo<string>(() => resolveTemplate(template, content, contextData), [template, content, contextData]);

    const hasValue = !!value && !!output;

    if (value && contentUrl && isLoading && template && hasExpressions(template)) {
        return <Skeleton width="100%" height={40} />;
    }

    return (
        <div>
            <HtmlComment text="Display Widget: FieldReferenceTextDisplay " />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                {output && <MarkdownRenderer>{output}</MarkdownRenderer>}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldReferenceTextDisplay;
