import type { DisplayLabelMode, IFieldDocument, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Typography } from '@mui/material';
import React, { useMemo } from 'react';
import { useAtomValue } from 'jotai';
import { get as lodashGet } from 'lodash';
import { resolveDetailed, hasExpressions, type ResolverContext } from 'herp-expressions';
import { widgetsAtom } from '../../../../app/AppContext';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import toStringifiedValue from '../toStringifiedValue';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldDocumentContentWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    /** Optional herp-expressions template authored in the widget config.
     *  When set, replaces the default "label: value" chain with the
     *  resolved string. Pills reference the document's subfields under
     *  the `field` context key (e.g. `{{context(field:./email;)}}`). */
    template?: string;
}

/**
 * Renders a FieldDocument as a single-line string chain of "label: value"
 * pairs — the "Subfields as String" display widget. For layout-based
 * rendering use the "Subfields in a Display" widget (which carries its own
 * `configuration.layout` and routes through `FieldDocumentDefault`).
 *
 * When the widget's `configuration.template` is set, the chain is replaced
 * by the resolved herp-expressions string. The resolver only resolves the
 * `field` context — paths like `/email` look up `value.email` directly on
 * the document. Unknown contexts fall through to the expression's fallback.
 */
function FieldDocumentContent(props: IFieldsDisplayWidgetProps<IValues, IFieldDocument, IFieldWidget<IFieldDocumentContentWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const widgets = useAtomValue(widgetsAtom);
    const labelMode = resolveDisplayLabel(widget, display);

    const template = widget?.configuration?.template;
    const templateOutput = useMemo<string | null>(() => {
        if (!template || !hasExpressions(template)) return null;
        if (typeof value !== 'object' || value === null) return null;
        const resolverContext: ResolverContext = {
            resolvePath(contextKey, path) {
                if (contextKey !== 'field') return undefined;
                // Paths come in slash-notation ("/email", "./email") — strip
                // leading "./" or "/" and translate to a lodash path. The
                // widget config form publishes the same `field` key with the
                // document's value as the source.
                const normalized = path.replace(/^\.?\//, '').replace(/\//g, '.');
                if (!normalized) return value;
                return lodashGet(value as IValues, normalized);
            },
        };
        const result = resolveDetailed(template, resolverContext);
        return typeof result.value === 'string' ? result.value : String(result.value ?? '');
    }, [template, value]);

    if (typeof value !== 'object' || value === null) {
        return null;
    }
    const hasValue = Object.keys(value).some((k) => !k.startsWith('_'));

    if (templateOutput !== null) {
        return (
            <div>
                <HtmlComment text="Display Widget: FieldDocumentContent (template)" />
                <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                    <Typography variant="body1">{templateOutput}</Typography>
                </FieldDisplayLabel>
            </div>
        );
    }

    const output = Object.entries(value).map(([key, val]) => {
        if (key.startsWith('_')) return undefined;
        const subField = field.fields?.[key];
        const label = subField && subField.label ? subField.label : key;
        if (typeof val !== 'object') {
            return (
                <React.Fragment key={key}>
                    <strong><T>{label}</T></strong>: {toStringifiedValue(val, subField, { widgets })}{' '}
                </React.Fragment>
            );
        }
        return undefined;
    }).filter((item) => item);

    return (
        <div>
            <HtmlComment text="Display Widget: FieldDocumentContent (string chain)" />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                <Typography variant="body1">{output}</Typography>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldDocumentContent;
