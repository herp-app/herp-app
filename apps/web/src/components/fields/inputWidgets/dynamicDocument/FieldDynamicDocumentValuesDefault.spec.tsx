import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render } from '@testing-library/react';
import type { IFieldDynamicDocumentValues, IFieldsInputWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';

import FieldDynamicDocumentValuesDefault from './FieldDynamicDocumentValuesDefault';

// The host form's state the widget reads: the sibling reference and whether
// the record already exists. Tests set them per case.
const host = vi.hoisted(() => ({
    reference: 'Content__masterdata__product.aaaaaaaaaaaaaaaaaaaaaaaa' as string | undefined,
    initialValues: { _hid: '' } as IValues,
    schema: undefined as ISchema | undefined,
}));

vi.mock('../../../translation/Translation', () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    TranslationProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));
vi.mock('../../../forms/fieldsLayer/FieldEditedUsersDefault', () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('../../../forms/fieldsLayer/FieldFocusingUsers', () => ({ default: () => null }));
vi.mock('../../../forms/fieldsLayer/OutlinedFieldset', () => ({
    default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
// The embedded form is not under test: it seeds the same defaults on its own.
vi.mock('../../../forms/Form', () => ({ default: () => null }));
vi.mock('../../../../utils/socket/useSystemEvents', () => ({ default: () => undefined }));
vi.mock('../../../../app/dataContext/useDataContextResolver', () => ({
    default: () => ({ resolved: undefined, error: undefined }),
}));
vi.mock('../../../forms/formContext/FormContext', () => ({
    useFormField: () => ({ value: host.reference }),
    useFormInitialValues: () => host.initialValues,
}));
vi.mock('../../../../utils/useConfiguration', () => ({
    default: (url?: string) => ({
        data: url?.includes('/schema/') ? { schema: host.schema } : undefined,
        isFetching: false,
        isError: false,
        refetch: () => Promise.resolve(),
    }),
}));

const SCHEMA = {
    breite: { _hid: 'Field.breite', type: 'field', fieldType: 'measure', name: 'breite', label: 'Breite', defaultValue: { amount: 500, unit: 'mm' } },
    material: { _hid: 'Field.material', type: 'field', fieldType: 'string', name: 'material', label: 'Material' },
} as unknown as ISchema;

const FIELD = {
    _hid: 'Field.values',
    type: 'field',
    fieldType: 'dynamicDocumentValues',
    name: 'specificationValues',
    label: 'Specification',
    schemaSource: { referenceField: 'product', schemaField: 'specificationAttributes' },
} as unknown as IFieldDynamicDocumentValues;

type Props = IFieldsInputWidgetProps<IValues, IFieldDynamicDocumentValues, IFieldWidget<IValues>>;

function renderWidget(value: IValues | undefined) {
    const onChange = vi.fn();
    const props = {
        field: FIELD,
        path: ['specificationValues'],
        value,
        widget: undefined,
        onChange,
        onFocus: () => undefined,
        onBlur: () => undefined,
        focusingUsers: [],
        editedUsers: [],
        error: undefined,
        errorShow: false,
        formConfiguration: undefined,
    } as unknown as Props;
    render(<FieldDynamicDocumentValuesDefault {...props} />);
    return onChange;
}

describe('FieldDynamicDocumentValuesDefault schema defaults', () => {
    beforeEach(() => {
        host.reference = 'Content__masterdata__product.aaaaaaaaaaaaaaaaaaaaaaaa';
        host.initialValues = { _hid: '' } as IValues;
        host.schema = SCHEMA;
    });

    it('commits the schema defaults of a new record upward, so the host form carries them untouched', () => {
        const onChange = renderWidget(undefined);
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith({ breite: { amount: 500, unit: 'mm' } }, ['specificationValues']);
    });

    it('leaves an existing record alone — a cleared attribute must not come back as its default', () => {
        host.initialValues = { _hid: 'Content__ordermanagement__inquiryPosition.bbbbbbbbbbbbbbbbbbbbbbbb' } as IValues;
        const onChange = renderWidget(undefined);
        expect(onChange).not.toHaveBeenCalled();
    });

    it('does not overwrite a value the record already carries', () => {
        const onChange = renderWidget({ _hid: '', breite: { amount: 300, unit: 'mm' } } as IValues);
        expect(onChange).not.toHaveBeenCalled();
    });

    it('commits nothing while the schema declares no defaults', () => {
        host.schema = { material: SCHEMA.material } as ISchema;
        const onChange = renderWidget(undefined);
        expect(onChange).not.toHaveBeenCalled();
    });
});
