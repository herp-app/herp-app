import type { IFieldDocument, IFieldsDisplayWidgetProps, IFieldsInputWidgetProps, IFieldWidget, ILayoutSlotMapping, IValues, LayoutField } from 'herp-types';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

/**
 * @file Spec that the document widgets (input and display) hand their layout's whole slot mappings
 * to the layout, with the per-placement overrides (label placement, visibility, widget, read
 * widget), so an embedded document layout honours them like every other layout.
 */

const captured = vi.hoisted(() => ({ input: undefined as LayoutField | undefined, display: undefined as LayoutField | undefined }));

vi.mock('../translation/Translation', () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
vi.mock('../forms/fieldsLayer/FieldsLayer', () => ({
    default: ({ widgetLayout }: { widgetLayout?: LayoutField }) => { captured.input = widgetLayout; return null; },
}));
vi.mock('../displays/DisplayFieldsLayer', () => ({
    default: ({ layouts }: { layouts?: LayoutField }) => { captured.display = layouts; return null; },
}));
vi.mock('./FieldDisplayLabel', () => ({
    FieldDisplayLabel: ({ children }: { children: ReactNode }) => <>{children}</>,
    resolveDisplayLabel: () => 'enable',
}));
vi.mock('../layout/LayoutSlotState', () => ({ useLayoutSlotState: () => ({ hidingEmpty: false }) }));
vi.mock('../../utils/useConfiguration', () => ({ default: () => ({ data: undefined }) }));
vi.mock('../../sections/admin/designer/_shared/field/useResolved', () => ({
    useResolvedLayout: () => ({ _hid: 'Layout.6526b7e0f1c2a3b4c5d6e7a0', root: { id: 'root', layout: 'stack', elements: [{ slot: { id: 'main' } }] } }),
}));

const { default: InputDocument } = await import('./inputWidgets/document/FieldDocumentDefault');
const { default: DisplayDocument } = await import('./displayWidgets/document/FieldDocumentDefault');

const SLOT: ILayoutSlotMapping = {
    slotId: 'main',
    element: { field: { fieldReference: 'Field__string.6526b7e0f1c2a3b4c5d6e7a1' } },
    labelPlacement: 'left',
    displayWidget: 'FieldWidget.6526b7e0f1c2a3b4c5d6e7a2',
};
const FIELD = {
    _hid: 'Field__document.6526b7e0f1c2a3b4c5d6e7a3', type: 'field', fieldType: 'document', bundle: 'b',
    name: 'address', label: 'Address', fields: {},
} as unknown as IFieldDocument;
const WIDGET = {
    _hid: 'FieldWidget.6526b7e0f1c2a3b4c5d6e7a4', type: 'fieldWidget', bundle: 'b', name: 'w', label: 'W',
    widgetType: 'FieldWidgetType.6526b7e0f1c2a3b4c5d6e7a5',
    configuration: { layout: { layout: 'Layout.6526b7e0f1c2a3b4c5d6e7a0', slots: [SLOT] } },
} as unknown as IFieldWidget<IValues>;

afterEach(() => cleanup());

describe('document widgets with a layout', () => {
    it('the input widget hands the whole slot mappings to its layout', () => {
        const props = { field: FIELD, path: ['address'], value: {}, onChange: vi.fn(), widget: WIDGET };
        render(<InputDocument {...(props as unknown as IFieldsInputWidgetProps<IValues, IFieldDocument, IFieldWidget<IValues>>)} />);
        expect(captured.input?.[0]?.slots).toEqual([SLOT]);
    });

    it('the display widget hands the whole slot mappings to its layout', () => {
        const props = { field: FIELD, value: { street: 'Main street' }, widget: WIDGET };
        render(<DisplayDocument {...(props as unknown as IFieldsDisplayWidgetProps<IValues, IFieldDocument, IFieldWidget<IValues>>)} />);
        expect(captured.display?.[0]?.slots).toEqual([SLOT]);
    });
});
