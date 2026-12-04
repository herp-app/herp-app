import type { IField, IFieldTypeInformation, ISchema, IValues } from 'herp-types';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider, createStore } from 'jotai';
import { useEffect } from 'react';
import { DataContextProvider, useDataContextSchemaById, useDataContextSet } from '../../../../../app/dataContext/DataContext';
import { DesignerSave } from '../save/DesignerSave';
import { LayoutEntityProvider } from '../layout/LayoutEntityContext';
import FieldEdit from './FieldEdit';

/**
 * @file Spec that the field settings take context pills in the prefix and the suffix: both get the
 * pill input, the other settings do not. Its picker offers the current user and tenant and the
 * record of the designer, as formValues and as contentValues, with the fields of a referenced
 * entity (article → code). The record comes from the designer itself (LayoutEntityProvider), not
 * from the data context of the designer: the forms of the sidebar publish their own `formValues`
 * there and clear it when they close, so it may be missing or wrong. The settings form itself does not publish into the designer's
 * scope, and neither does the preview of the default value, also not after a switch to another field.
 * The format of a serial field takes pills too: its context pills read the record being created as
 * `record` (the key the server resolves), so its picker offers only that key.
 */

/** What the pill input of one setting saw, by its label. */
const seen = vi.hoisted(() => new Map<string, { keys: string[]; data: Record<string, { schema?: unknown }> }>());

vi.mock('../../../../../components/translation/Translation', () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    TranslationProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
    getTranslations: () => ({}),
    reportMissingTranslationKey: () => undefined,
}));

// The pill input stands in for a probe: it notes the context keys its picker may offer.
vi.mock('../../../../../components/fields/dataInputField/DataInput', async () => {
    const { useMergedDataContext } = await import('../../../../../app/dataContext/DataContext');
    const { useAvailableContracts } = await import('../../../../../app/dataContext/ConfigContext');
    function ProbeDataInput(props: { label?: string; ariaLabel?: string }) {
        const { data } = useMergedDataContext();
        const available = useAvailableContracts();
        const name = props.ariaLabel || props.label || '';
        seen.set(name, { keys: available ? [...available.keys].sort() : [], data });
        return <div data-pill-input={name} />;
    }
    return { default: ProbeDataInput };
});

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
const EXPRESSIONS = { mode: 'store', allowed: ['context'] };

const STRING_TYPE = {
    fieldType: 'string',
    label: 'Text',
    description: '',
    schema: {
        label: { _hid: 'Field__string.6b0530446ace1f78f83d8630', type: 'field', bundle: BUNDLE, name: 'label', label: 'Label', fieldType: 'string' },
        // Its setting shows a preview of the field (DefaultValueOverride), a form of its own.
        defaultValue: { _hid: 'Field__string.6b0530446ace1f78f83d8638', type: 'field', bundle: BUNDLE, name: 'defaultValue', label: 'Default value', fieldType: 'string', optional: true },
        options: {
            _hid: 'Field__document.6b0530446ace1f78f83d8631', type: 'field', bundle: BUNDLE, name: 'options', label: 'Options', fieldType: 'document', optional: true,
            fields: {
                prefix: { _hid: 'Field__string.6b0530446ace1f78f83d8632', type: 'field', bundle: BUNDLE, name: 'prefix', label: 'Prefix', fieldType: 'string', optional: true, expressions: EXPRESSIONS },
                suffix: { _hid: 'Field__string.6b0530446ace1f78f83d8633', type: 'field', bundle: BUNDLE, name: 'suffix', label: 'Suffix', fieldType: 'string', optional: true, expressions: EXPRESSIONS },
            },
        },
    },
} as unknown as IFieldTypeInformation;

const SERIAL_EXPRESSIONS = { mode: 'store', allowed: ['index', 'date', 'generate', 'parentIndex', 'text', 'context'] };
const SERIAL_TYPE = {
    fieldType: 'serial',
    label: 'Serial',
    description: '',
    schema: {
        label: { _hid: 'Field__string.6b0530446ace1f78f83d863c', type: 'field', bundle: BUNDLE, name: 'label', label: 'Label', fieldType: 'string' },
        format: { _hid: 'Field__string.6b0530446ace1f78f83d863d', type: 'field', bundle: BUNDLE, name: 'format', label: 'Format', fieldType: 'string', expressions: SERIAL_EXPRESSIONS },
    },
} as unknown as IFieldTypeInformation;

vi.mock('../../../../../utils/useConfiguration', () => ({
    default: (url?: string) => ({ data: url === '/fields/types' ? [STRING_TYPE, SERIAL_TYPE] : undefined }),
}));

const FIELD = {
    _hid: 'Field__string.6b0530446ace1f78f83d8634', type: 'field', bundle: BUNDLE, name: 'title', label: 'Title', fieldType: 'string',
    options: { prefix: '{{context(contentValues:/article/code;defaultValue:)}}' },
} as unknown as IField;
/** A serial field: its format reads the record being created as `record` on the server. */
const SERIAL_FIELD = {
    _hid: 'Field__serial.6b0530446ace1f78f83d863e', type: 'field', bundle: BUNDLE, name: 'sku', label: 'SKU', fieldType: 'serial',
    format: '{{context(record:/article/code)}}-{{index(sku;5)}}',
} as unknown as IField;
/** A second field of the designer, to switch to. */
const OTHER_FIELD = {
    _hid: 'Field__string.6b0530446ace1f78f83d8639', type: 'field', bundle: BUNDLE, name: 'subtitle', label: 'Subtitle', fieldType: 'string',
} as unknown as IField;

/** The fields of the variant entity the designer edits: its article is a reference. */
const VARIANT_FIELDS = {
    article: { _hid: 'Field__reference.6b0530446ace1f78f83d8635', type: 'field', bundle: BUNDLE, name: 'article', label: 'Article', fieldType: 'reference', reference: { type: 'Content__shop__articles' } },
} as unknown as ISchema;
const ARTICLE_ENTITY = {
    _hid: 'Entity.6b0530446ace1f78f83d8636', name: 'articles', label: 'Articles',
    fields: { code: { _hid: 'Field__string.6b0530446ace1f78f83d8637', type: 'field', bundle: BUNDLE, name: 'code', label: 'Code', fieldType: 'string' } },
};

/** The schema a form of the designer's sidebar publishes as `formValues` (here the form settings). */
const SIDEBAR_FORM_FIELDS = {
    label: { _hid: 'Field__string.6b0530446ace1f78f83d863a', type: 'field', bundle: BUNDLE, name: 'label', label: 'Label', fieldType: 'string' },
} as unknown as ISchema;

/** The designer's scope: a sidebar form published its settings as `formValues`, or nothing is published. */
function DesignerScope({ publishes, onFormValues }: { publishes?: ISchema; onFormValues: (schema: ISchema | undefined) => void }) {
    const [setContext] = useDataContextSet('formValues');
    useEffect(() => {
        if (publishes) setContext({ _hid: '' } as unknown as IValues, publishes);
    }, [setContext, publishes]);
    onFormValues(useDataContextSchemaById('formValues'));
    return null;
}

function renderFieldEdit({ scopePublishes = SIDEBAR_FORM_FIELDS, field: firstField = FIELD }: { scopePublishes?: ISchema | null; field?: IField } = {}) {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['/entities/shop/articles'], ARTICLE_ENTITY);
    const designerFormValues: { current?: ISchema } = {};
    const store = createStore();
    const tree = (field: IField) => <Provider store={store}>
        <QueryClientProvider client={queryClient}>
            <DesignerSave dryRun>
                <DataContextProvider contextName="formDesignerScope">
                    <DesignerScope publishes={scopePublishes ?? undefined} onFormValues={(schema) => { designerFormValues.current = schema; }} />
                    <LayoutEntityProvider value={{ entityHid: 'Entity.6b0530446ace1f78f83d863b', fields: VARIANT_FIELDS }}>
                        <FieldEdit hid={String(field._hid)} field={field} />
                    </LayoutEntityProvider>
                </DataContextProvider>
            </DesignerSave>
        </QueryClientProvider>
    </Provider>;
    const result = render(tree(firstField));
    /** Selects another field in the designer: FieldEdit stays, its settings form remounts. */
    const switchTo = (field: IField) => result.rerender(tree(field));
    return { ...result, designerFormValues, switchTo };
}

/** The schema the picker of `label` sees under `key`. */
function schemaSeen(label: string, key: string): Record<string, { fields?: Record<string, unknown> }> | undefined {
    return seen.get(label)?.data[key]?.schema as Record<string, { fields?: Record<string, unknown> }> | undefined;
}

afterEach(() => {
    cleanup();
    seen.clear();
});

describe('FieldEdit prefix and suffix', () => {
    it('gives the prefix and the suffix the pill input, the other settings not', async () => {
        const { container } = renderFieldEdit();
        await waitFor(() => expect(container.querySelector('[data-pill-input="Prefix"]')).not.toBeNull());
        expect(container.querySelector('[data-pill-input="Suffix"]')).not.toBeNull();
        expect(container.querySelector('[data-pill-input="Label"]')).toBeNull();
    });

    it('offers the user, the tenant and the record with its referenced fields', async () => {
        renderFieldEdit();
        await waitFor(() => expect(schemaSeen('Prefix', 'contentValues')?.article?.fields).toHaveProperty('code'));
        expect(seen.get('Prefix')?.keys).toEqual(['contentValues', 'currentTenant', 'currentUser', 'formValues']);
        expect(schemaSeen('Prefix', 'formValues')?.article?.fields).toHaveProperty('code');
        expect(schemaSeen('Suffix', 'contentValues')?.article?.fields).toHaveProperty('code');
    });

    it('keeps the record of the designer: the settings form does not publish its own values', async () => {
        const { container, designerFormValues } = renderFieldEdit();
        await waitFor(() => expect(container.querySelector('[data-pill-input="Prefix"]')).not.toBeNull());
        expect(designerFormValues.current).toEqual(SIDEBAR_FORM_FIELDS);
        await waitFor(() => expect(schemaSeen('Prefix', 'formValues')?.article?.fields).toHaveProperty('code'));
        expect(schemaSeen('Prefix', 'formValues')).not.toHaveProperty('label');
    });

    it('offers the record also when a closed sidebar form cleared the formValues of the designer', async () => {
        renderFieldEdit({ scopePublishes: null });
        await waitFor(() => expect(schemaSeen('Prefix', 'formValues')?.article?.fields).toHaveProperty('code'));
        expect(schemaSeen('Prefix', 'contentValues')?.article?.fields).toHaveProperty('code');
    });


    it('keeps the record of the designer after a switch to another field with a default value preview', async () => {
        const { container, switchTo } = renderFieldEdit();
        await waitFor(() => expect(schemaSeen('Prefix', 'formValues')?.article?.fields).toHaveProperty('code'));
        expect(container.querySelector('[data-pill-input="Prefix"]')).not.toBeNull();
        seen.clear();
        switchTo(OTHER_FIELD);
        await waitFor(() => expect(seen.get('Prefix')).toBeDefined());
        // Give the remounted preview the time to publish, if it did.
        await new Promise((resolve) => setTimeout(resolve, 50));
        await waitFor(() => expect(schemaSeen('Prefix', 'formValues')?.article?.fields).toHaveProperty('code'));
        expect(schemaSeen('Prefix', 'contentValues')?.article?.fields).toHaveProperty('code');
        expect(schemaSeen('Prefix', 'formValues')).not.toHaveProperty('subtitle');
    });
});

describe('FieldEdit serial format', () => {
    it('gives the format the pill input and offers the record being created as `record`', async () => {
        const { container } = renderFieldEdit({ field: SERIAL_FIELD });
        await waitFor(() => expect(container.querySelector('[data-pill-input="Format"]')).not.toBeNull());
        await waitFor(() => expect(schemaSeen('Format', 'record')?.article?.fields).toHaveProperty('code'));
        // The server resolves only `record` in a format, so the picker offers no other context key.
        expect(seen.get('Format')?.keys).toEqual(['record']);
        expect(container.querySelector('[data-pill-input="Label"]')).toBeNull();
    });
});
