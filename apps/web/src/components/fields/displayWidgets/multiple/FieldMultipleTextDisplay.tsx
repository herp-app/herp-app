import type { DisplayLabelMode, IField, IFieldMultiple, IFieldReference, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { parseContentType } from 'herp-types';
import { Skeleton } from 'herp-ui';
import { useQueries } from '@tanstack/react-query';
import { hasExpressions } from 'herp-expressions';
import { getHid } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { MarkdownRenderer } from '../string/FieldStringMarkdown';
import { derivePopulatePaths, resolveTemplate, withPopulate } from '../../../../utils/referenceTemplate';
import { useMergedDataContext } from '../../../../app/dataContext/DataContext';

/**
 * @file Display widget of a multiple field that renders each item through a markdown template
 * (reference items are fetched first) and joins them with a separator.
 */

interface IFieldMultipleTextWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    /** Markdown template rendered per item; expressions resolve against each
     *  item under `referencedContent` (incl. populated reference chains). */
    itemText?: string;
    /** Text inserted between items (e.g. `, ` or ` · `). */
    separator?: string;
}

/**
 * Display widget for a `multiple` field that builds one inline markdown string
 * from its items: each item is rendered via `itemText` (expressions resolved
 * against the item — for reference items, the fetched & populated referenced
 * content), joined by `separator`. Reference chains resolve like the single
 * reference text widget (populate paths derived from the template).
 */
function FieldMultipleTextDisplay(props: IFieldsDisplayWidgetProps<Array<unknown>, IFieldMultiple, IFieldWidget<IFieldMultipleTextWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const labelMode = resolveDisplayLabel(widget, display);
    const itemText = widget?.configuration?.itemText;
    const separator = widget?.configuration?.separator ?? '';
    const items = Array.isArray(value) ? value : [];

    const itemsField = field.items as IField | undefined;
    const itemsRefType = (itemsField as IFieldReference | undefined)?.reference?.type;
    const itemsRef = itemsRefType ? parseContentType(itemsRefType) : undefined;
    const isRefItems = itemsRef !== undefined;
    const populate = derivePopulatePaths(itemText);

    // Reference items need their content fetched (with the derived populate) so
    // the template resolves; non-reference items ARE their content already.
    const itemQueries = useQueries({
        queries: (isRefItems ? items : []).map((item) => ({
            queryKey: [withPopulate(`/content/${itemsRef?.bundle}/${itemsRef?.entity}/${getHid(item as Parameters<typeof getHid>[0])}`, populate)],
            staleTime: 1000 * 60 * 5,
            enabled: !!item,
        })),
    });

    const { data: contextData } = useMergedDataContext();
    const text = items
        .map((item, i) => resolveTemplate(itemText, isRefItems ? itemQueries[i]?.data : item, contextData))
        .filter((s) => !!s)
        .join(separator);

    const hasValue = items.length > 0 && !!text;
    const loading = isRefItems && itemQueries.some((q) => q.isLoading);
    if (loading && itemText && hasExpressions(itemText)) {
        return <Skeleton variant="rounded" width="100%" height={40} />;
    }

    return (
        <div>
            <HtmlComment text="Display Widget: FieldMultipleTextDisplay " />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                {text && <MarkdownRenderer>{text}</MarkdownRenderer>}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldMultipleTextDisplay;
