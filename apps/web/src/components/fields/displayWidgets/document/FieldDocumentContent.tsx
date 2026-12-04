import type { DisplayLabelMode, IDataContextState, IFieldDocument, IFieldsDisplayWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import { Text } from 'herp-ui';
import React, { useMemo } from 'react';
import { useAtomValue } from 'jotai';
import { hasExpressions } from 'herp-expressions';
import { widgetsAtom } from '../../../../app/AppContext';
import { useMergedDataContext } from '../../../../app/dataContext/DataContext';
import { resolveContextDetailed } from '../../../../app/dataContext/useDataContextResolver';
import HtmlComment from '../../../../utils/HtmlComment';
import T, { useT } from '../../../translation/Translation';
import { useDisplayTimeZone } from '../../../../utils/displayTimeZone';
import { useDatePickerLocale } from '../../../../utils/dateFormats';
import toStringifiedValue, { hasStringConversion } from '../toStringifiedValue';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import styles from './FieldDocumentContent.module.css';

/**
 * @file Display widget "Subfields as String" of a document field: the subfields as one
 * "label: value" line (or a resolved template) in the herp-ui body text style. A composite
 * subfield (date range, measure, key value) shows through its text conversion, a date range in the
 * display zone and the user's locale. In a template a pill of the whole composite subfield shows
 * that text too, and a pill of one of its parts (like /period/startLocal) still gets the part.
 */

type TextDependencies = Parameters<typeof toStringifiedValue>[2];

/**
 * The document values for a template: a composite subfield with a text conversion becomes a copy
 * that turns into its text when the resolver makes a string of it. Its parts stay as they are.
 */
function withSubfieldTexts(value: IValues, fields: IFieldDocument['fields'], dependencies: TextDependencies): IValues {
    const out: IValues = { ...value };
    for (const [key, val] of Object.entries(value)) {
        const subField = fields?.[key];
        if (key.startsWith('_') || typeof val !== 'object' || val === null || Array.isArray(val)) continue;
        if (!subField || !hasStringConversion(subField)) continue;
        const text = toStringifiedValue(val, subField, dependencies);
        const copy = { ...val };
        // Not enumerable, so the copy has the same keys as the value
        Object.defineProperty(copy, 'toString', { value: () => text, enumerable: false });
        out[key] = copy;
    }
    return out;
}

interface IFieldDocumentContentWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    /** Optional herp-expressions template authored in the widget config.
     *  When set, replaces the default "label: value" chain with the
     *  resolved string. Pills reference the document's own subfields under
     *  the `documentValues` context key (e.g. `{{context(documentValues:/email;)}}`)
     *  and may also reference outer-scope keys (`contentValues`, `currentUser`). */
    template?: string;
}

/**
 * Renders a FieldDocument as a single-line string chain of "label: value"
 * pairs — the "Subfields as String" display widget. For layout-based
 * rendering use the "Subfields in a Display" widget (which carries its own
 * `configuration.layout` and routes through `FieldDocumentDefault`).
 *
 * When the widget's `configuration.template` is set, the chain is replaced by
 * the resolved herp-expressions string. Resolution runs against the standard
 * DataContext chain with the document's own value injected as `documentValues`
 * (innermost) — so the template resolves both the document's subfields AND
 * outer-scope keys (`contentValues`, `currentUser`, `contentId`) that the
 * surrounding Display/Form publishes. The widget config's ConfigContext offers
 * the same keys in the pill picker, keeping designer and runtime consistent.
 */
function FieldDocumentContent(props: IFieldsDisplayWidgetProps<IValues, IFieldDocument, IFieldWidget<IFieldDocumentContentWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const t = useT();
    const widgets = useAtomValue(widgetsAtom);
    const labelMode = resolveDisplayLabel(widget, display);
    const merged = useMergedDataContext();
    const timeZone = useDisplayTimeZone();
    const locale = useDatePickerLocale();
    const dependencies = useMemo<TextDependencies>(() => ({ widgets, t, timeZone, locale }), [widgets, t, timeZone, locale]);

    const template = widget?.configuration?.template;
    const templateOutput = useMemo<string | null>(() => {
        if (!template || !hasExpressions(template)) return null;
        if (typeof value !== 'object' || value === null) return null;
        // Inject the document's own value as `documentValues` on top of the live
        // merged chain, then resolve through the standard resolver.
        const ctx: IDataContextState = {
            ...merged,
            data: {
                ...merged.data,
                documentValues: { values: withSubfieldTexts(value as IValues, field.fields, dependencies), schema: (field.fields ?? {}) as ISchema },
            },
        };
        const { resolved } = resolveContextDetailed({ _hid: '', t: template }, ctx);
        const out = (resolved as { t?: unknown } | undefined)?.t;
        return typeof out === 'string' ? out : String(out ?? '');
    }, [template, value, merged, field.fields, dependencies]);

    if (typeof value !== 'object' || value === null) {
        return null;
    }
    const hasValue = Object.keys(value).some((k) => !k.startsWith('_'));

    if (templateOutput !== null) {
        return (
            <div>
                <HtmlComment text="Display Widget: FieldDocumentContent (template)" />
                <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                    <Text variant="body1">{templateOutput}</Text>
                </FieldDisplayLabel>
            </div>
        );
    }

    const output = Object.entries(value).map(([key, val]) => {
        if (key.startsWith('_')) return undefined;
        const subField = field.fields?.[key];
        const label = subField && subField.label ? subField.label : key;
        let text: string;
        if (typeof val !== 'object') {
            text = toStringifiedValue(val, subField, dependencies);
        } else {
            // An object only shows when its field has a text, like a date range or a measure
            if (val === null || Array.isArray(val) || !subField || !hasStringConversion(subField)) return undefined;
            text = toStringifiedValue(val, subField, dependencies);
            if (!text) return undefined;
        }
        return (
            <React.Fragment key={key}>
                <span className={styles.subLabel}><T>{label}</T></span>: {text}{' '}
            </React.Fragment>
        );
    }).filter((item) => item);

    return (
        <div>
            <HtmlComment text="Display Widget: FieldDocumentContent (string chain)" />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                <Text variant="body1">{output}</Text>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldDocumentContent;
